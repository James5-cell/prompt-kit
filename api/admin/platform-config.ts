import { getPlatformConfig, initDb, savePlatformConfig, verifyFirebaseToken } from '../_lib/db.js';
import { isPlatformModel } from '../_lib/ai/providerFactory.js';

interface VercelRequest {
  method?: string;
  headers: Record<string, string>;
  body?: { defaultProvider?: string; defaultModel?: string };
}

interface VercelResponse {
  status: (code: number) => VercelResponse;
  json: (data: unknown) => void;
  setHeader: (name: string, value: string) => void;
  end: () => void;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'GET, POST, OPTIONS');
    return res.status(204).end();
  }
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed.' });
  if (!initDb()) return res.status(503).json({ error: 'Firebase is unavailable.' });

  try {
    if (req.method === 'GET') {
      const config = await getPlatformConfig();
      return res.status(200).json({
        defaultProvider: typeof config?.defaultProvider === 'string' ? config.defaultProvider : '',
        defaultModel: typeof config?.defaultModel === 'string' ? config.defaultModel : '',
      });
    }

    const admin = await verifyFirebaseToken(req.headers.authorization ?? req.headers.Authorization);
    if (admin?.admin !== true) return res.status(403).json({ error: 'Admin permissions required.' });

    const { defaultProvider, defaultModel } = req.body || {};
    if (!defaultProvider || !defaultModel || !isPlatformModel(defaultProvider, defaultModel)) {
      return res.status(400).json({ error: 'Select a supported platform provider and model.' });
    }

    await savePlatformConfig({ defaultProvider, defaultModel, updatedBy: admin.uid });
    return res.status(200).json({ success: true });
  } catch {
    console.warn('[platform-config] Configuration request failed.');
    return res.status(503).json({ error: 'Platform model settings are unavailable.' });
  }
}
