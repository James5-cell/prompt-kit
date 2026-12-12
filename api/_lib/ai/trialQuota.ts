import { createHash, randomUUID } from 'node:crypto';
import { Timestamp, type DocumentReference, type Firestore } from 'firebase-admin/firestore';
import { isPublicPrompt } from '../../../src/utils/promptVisibility.js';

export const TRIAL_TURN_LIMIT = 5;
const DAY = 86_400_000;

function budget(envValue: string | undefined, fallback: number): number {
  if (!envValue?.trim()) return fallback;
  const value = Number(envValue);
  return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

type Reservation = { trialId: string } | { reason: 'quota' | 'invalid-trial' | 'duplicate' | 'prompt-changed' };

export async function reserveTrialTurn(
  firestore: Firestore,
  { uid, promptRef, promptContent, usageMode, trialId, requestId }: {
    uid: string; promptRef: DocumentReference; promptContent: string; usageMode: string; trialId?: string; requestId: string;
  },
): Promise<Reservation> {
  const clock = Date.now();
  const day = new Date(clock).toISOString().slice(0, 10);
  const expiresAt = Timestamp.fromMillis(Date.parse(day) + 2 * DAY);
  const owner = createHash('sha256').update(uid).digest('hex');
  const promptId = promptRef.id;
  const activeTrialId = trialId ?? randomUUID();
  const quota = firestore.collection('aiTrialQuotas');
  const trial = quota.doc(`trial_${activeTrialId}`);
  const userDay = quota.doc(`account_${day}_${owner}`);
  const platformDay = quota.doc(`platform_${day}`);
  const receipt = quota.doc(`request_${owner}_${requestId}`);
  const userLimit = budget(process.env.PROMPT_KIT_ACCOUNT_DAILY_TURNS, 20);
  const platformLimit = budget(process.env.PROMPT_KIT_PLATFORM_DAILY_TURNS, 1000);

  return firestore.runTransaction<Reservation>(async transaction => {
    const [seen, state, user, platform, candidate] = await transaction.getAll(receipt, trial, userDay, platformDay, promptRef);
    if (seen.exists) return { reason: 'duplicate' };
    const currentPrompt = candidate.data();
    if (!currentPrompt || !isPublicPrompt(currentPrompt) || currentPrompt.content !== promptContent || currentPrompt.usageMode !== usageMode) {
      return { reason: 'prompt-changed' };
    }
    if (trialId && (!state.exists || state.get('owner') !== owner || state.get('promptId') !== promptId
      || (state.get('expiresAt')?.toMillis() ?? 0) <= clock)) {
      return { reason: 'invalid-trial' };
    }
    const turns = state.get('count') ?? 0;
    const userTurns = user.get('count') ?? 0;
    const platformTurns = platform.get('count') ?? 0;
    if (turns >= TRIAL_TURN_LIMIT || userTurns >= userLimit || platformTurns >= platformLimit) {
      return { reason: 'quota' };
    }

    transaction.set(trial, { owner, promptId, count: turns + 1, expiresAt: state.get('expiresAt') ?? Timestamp.fromMillis(clock + DAY) });
    transaction.set(userDay, { count: userTurns + 1, expiresAt });
    transaction.set(platformDay, { count: platformTurns + 1, expiresAt });
    transaction.create(receipt, { expiresAt: Timestamp.fromMillis(clock + DAY) });
    return { trialId: activeTrialId };
  });
}
