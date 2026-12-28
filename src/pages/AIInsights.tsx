import { Sparkles } from 'lucide-react';
import ResourcePage from '../components/ResourcePage';

export default function AIInsights() {
  return (
    <ResourcePage
      name="AI Insights"
      seoTitle="AI Insights — 提示詞洞察與趨勢分析"
      description="AI Research, Essays &amp; Library: 深度探討人工智慧、Agent 架構設計與精選研究筆記。"
      canonical="https://www.205011.xyz/ai-insights"
      heading="AI Research, Essays &amp; Library"
      subtitle="Deep essays on artificial intelligence, agentic design, and curated research notes."
      overview="AI Insights is a curated collection of essays, research summaries, and engineering logs exploring the evolution of LLMs, agentic workflows, and future technology trends."
      topics={[
        "In-depth analysis of prompt-to-agent architectures.",
        "Evaluations of specialized small models vs. generalist LLMs.",
        "Philosophical essays and predictions on multi-agent collaboration.",
      ]}
      terminal="ai-insights --info"
      listCommand="$ list --essays"
      href="https://www.postsoma-2050.com/ai-insights"
      icon={Sparkles}
      accent="research"
    />
  );
}
