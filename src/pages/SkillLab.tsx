import { GraduationCap } from 'lucide-react';
import ResourcePage from '../components/ResourcePage';

export default function SkillLab() {
  return (
    <ResourcePage
      name="Skill Lab"
      seoTitle="Skill Lab — 提示詞工程實驗室"
      description="Master AI Workflow Engineering: 實用指南、模板與進階提示詞設計架構。"
      canonical="https://www.205011.xyz/skill-lab"
      heading="Master AI Workflow Engineering"
      subtitle="Hands-on guides, templates, and frameworks for advanced prompt design."
      overview="Skill Lab is our dedicated learning resource platform designed to take you from basic AI chatting to professional prompt engineering and automated agent workflow creation."
      topics={[
        "Step-by-step guides on Structured Prompt frameworks (CO-STAR, XML tagging).",
        "Advanced workflow templates for logic parsing and validation.",
        "Real-world case studies in code translation, system prompt architectures, and context control.",
      ]}
      terminal="skill-lab --info"
      listCommand="$ list --modules"
      href="https://205055.xyz/"
      icon={GraduationCap}
      accent="skill"
    />
  );
}
