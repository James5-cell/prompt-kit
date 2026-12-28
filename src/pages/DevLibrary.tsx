import { Code2 } from 'lucide-react';
import ResourcePage from '../components/ResourcePage';

export default function DevLibrary() {
  return (
    <ResourcePage
      name="DevLibrary"
      seoTitle="Dev Library — 開發者代碼與工具庫"
      description="Bilingual Dev Resources: 雙語編程文檔、技術深度解析與架構模式。"
      canonical="https://www.205011.xyz/dev-library"
      heading="Bilingual Dev Resources"
      subtitle="Bilingual programming documents, technical deep dives, and patterns."
      overview="DevLibrary hosts high-quality coding references and deep technical articles for software engineers looking to bridge concepts across languages and build robust systems."
      topics={[
        "Design patterns in Modern TypeScript and React 19.",
        "System design checklists and performance optimization techniques.",
        "API integration best practices and secure local data strategies.",
      ]}
      terminal="dev-library --info"
      listCommand="$ list --topics"
      href="https://205022.xyz/"
      icon={Code2}
      accent="dev"
    />
  );
}
