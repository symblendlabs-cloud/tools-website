import { lazy, Suspense, useEffect, useState, type ComponentType } from "react";
import { useParams } from "react-router";
import { getToolBySlug } from "../../../private/integration/load-site-content";
import { toolLoaders, type ToolModuleLoader } from "../../tools/_loaders";
import { VARIANT_MANIFEST, type GeneratedVariantEntry } from "../../tools/sql-to-nosql-query-translator/variant-manifest.generated";
import { Container } from "../../ui/container";
import ToolContentSections from "./tool-content-sections";
import NotFound from "./not-found";
import type { Route } from "./+types/tool-variant";

interface ToolComponentProps {
  initialVariant?: string;
}

type ToolComponent = ComponentType<ToolComponentProps>;

interface LoaderState {
  Component: ToolComponent;
}

const SITE_ORIGIN = "https://chifral.pages.dev";

function findVariant(toolSlug: string | undefined, variantSlug: string | undefined): GeneratedVariantEntry | null {
  if (toolSlug === undefined || variantSlug === undefined) return null;
  for (const v of VARIANT_MANIFEST.variants) {
    if (v.toolSlug === toolSlug && v.slug === variantSlug) return v;
  }
  return null;
}

export async function loader({ params }: Route.LoaderArgs) {
  const tool = await getToolBySlug(params.slug);
  if (!tool) {
    throw new Response("Tool not found", { status: 404 });
  }
  return { tool };
}

export function meta({ loaderData, params }: Route.MetaArgs) {
  const toolSlug = params.slug;
  const variantSlug = params.variant;
  if (!loaderData || toolSlug === undefined || variantSlug === undefined) {
    return [
      { title: "Tool not found" },
      { name: "robots", content: "noindex, nofollow" },
    ];
  }

  const entry = findVariant(toolSlug, variantSlug);
  if (entry === null) {
    return [{ title: loaderData.tool.name }];
  }

  const canonical = `${SITE_ORIGIN}/tools/${toolSlug}/${entry.slug}/`;

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: entry.title,
    description: entry.description,
    applicationCategory: "DeveloperApplication",
    operatingSystem: "Web browser",
    url: canonical,
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  };

  const breadcrumbs = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: `${SITE_ORIGIN}/` },
      { "@type": "ListItem", position: 2, name: "Tools", item: `${SITE_ORIGIN}/tools/` },
      { "@type": "ListItem", position: 3, name: entry.title, item: canonical },
    ],
  };

  const faqs = loaderData.tool.content.faqs;
  const faqPage =
    faqs.length > 0
      ? {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: faqs.map((faq) => ({
            "@type": "Question",
            name: faq.question,
            acceptedAnswer: { "@type": "Answer", text: faq.answer },
          })),
        }
      : null;

  return [
    { title: entry.title },
    { name: "description", content: entry.description },
    { tagName: "link", rel: "canonical", href: canonical },
    { "script:ld+json": jsonLd },
    { "script:ld+json": breadcrumbs },
    ...(faqPage !== null ? [{ "script:ld+json": faqPage }] : []),
  ];
}

function LoadingPlaceholder() {
  return <div className="mx-auto max-w-6xl px-4 py-8 text-slate-600">Loading…</div>;
}

function useToolComponent(loader: ToolModuleLoader): ToolComponent {
  const [state, setState] = useState<LoaderState | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loader().then((mod) => {
      if (!cancelled) setState({ Component: mod.default as ToolComponent });
    });
    return () => {
      cancelled = true;
    };
  }, [loader]);

  if (state === null) {
    return LoadingPlaceholder;
  }
  return state.Component;
}

interface VariantInterfaceProps {
  loader: ToolModuleLoader;
  variant: string;
}

function VariantInterface({ loader, variant }: VariantInterfaceProps) {
  const Component = useToolComponent(loader);
  return <Component initialVariant={variant} />;
}

export default function ToolVariantRoute({ loaderData, params }: Route.ComponentProps) {
  const slug = params.slug;
  const variantSlug = params.variant;

  if (slug === undefined || variantSlug === undefined) {
    return <NotFound />;
  }

  const moduleLoader: ToolModuleLoader | undefined = toolLoaders[slug];
  if (moduleLoader === undefined) {
    return <NotFound />;
  }

  const { tool } = loaderData;
  const content = tool.content;

  return (
    <main>
      <Container className="pt-4 pb-10 sm:pt-6 sm:pb-14">
        
        <div className="mt-8">
          <VariantInterface loader={moduleLoader} variant={variantSlug} />
        </div>

        <ToolContentSections
          instructions={content.instructions}
          examples={content.examples}
          faqs={content.faqs}
          references={content.references}
        />
      </Container>
    </main>
  );
}