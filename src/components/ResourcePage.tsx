import { ArrowRight, ExternalLink, Terminal, type LucideIcon } from 'lucide-react';
import { ICON_SIZE } from '../config/iconSizes';
import { useNoIndex } from '../hooks/useNoIndex';
import SEOHead from './SEOHead';
import './ResourcePage.css';

interface ResourcePageProps {
  name: string;
  seoTitle: string;
  description: string;
  canonical: string;
  heading: string;
  subtitle: string;
  overview: string;
  topics: string[];
  terminal: string;
  listCommand: string;
  href: string;
  icon: LucideIcon;
  accent: 'skill' | 'dev' | 'research';
}

export default function ResourcePage({
  name, seoTitle, description, canonical, heading, subtitle, overview,
  topics, terminal, listCommand, href, icon: Icon, accent,
}: ResourcePageProps) {
  useNoIndex();

  return (
    <div className={`resource-page resource-page--${accent}`}>
      <SEOHead noindex title={seoTitle} description={description} canonical={canonical} />
      <h1>{name}</h1>
      <section className="resource-panel card-base">
        <header className="resource-panel-heading">
          <span className="resource-panel-icon"><Icon size={ICON_SIZE.xl} aria-hidden="true" /></span>
          <div>
            <h2>{heading}</h2>
            <p>{subtitle}</p>
          </div>
        </header>

        <div className="resource-terminal">
          <div className="resource-terminal-header" aria-hidden="true">
            <span className="resource-terminal-dot" />
            <span className="resource-terminal-dot" />
            <span className="resource-terminal-dot" />
            <Terminal size={ICON_SIZE.xs} />
            <span>{terminal}</span>
          </div>
          <code>$ cat overview.md</code>
          <p>{overview}</p>
          <code>{listCommand}</code>
          <ul>
            {topics.map(topic => (
              <li key={topic}><ArrowRight size={ICON_SIZE.xs} aria-hidden="true" />{topic}</li>
            ))}
          </ul>
        </div>

        <a className="btn-primary resource-visit" href={href} target="_blank" rel="noopener noreferrer">
          Visit {name} <ExternalLink size={ICON_SIZE.sm} aria-hidden="true" />
        </a>
      </section>
    </div>
  );
}
