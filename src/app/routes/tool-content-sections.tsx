interface SectionHeadingProps {
  id: string;
  children: string;
}

function SectionHeading({ id, children }: SectionHeadingProps) {
  return (
    <h2
      id={id}
      className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
    >
      {children}
    </h2>
  );
}

export interface ContentInstruction {
  id: string;
  step: number;
  text: string;
}

export interface ContentExample {
  id: string;
  title: string;
  input: string;
  output: string;
}

export interface ContentFaq {
  id: string;
  question: string;
  answer: string;
}

export interface ContentReference {
  id: string;
  title: string;
  url: string;
}

export interface ToolContentSectionsProps {
  instructions: ReadonlyArray<ContentInstruction>;
  examples: ReadonlyArray<ContentExample>;
  faqs: ReadonlyArray<ContentFaq>;
  references: ReadonlyArray<ContentReference>;
}

export default function ToolContentSections({
  instructions,
  examples,
  faqs,
  references,
}: ToolContentSectionsProps) {
  const hasInstructions = instructions.length > 0;
  const hasExamples = examples.length > 0;
  const hasFaqs = faqs.length > 0;
  const hasReferences = references.length > 0;

  return (
    <div className="mt-16 space-y-12">
      {hasInstructions ? (
        <section aria-labelledby="instructions-heading">
          <SectionHeading id="instructions-heading">Instructions</SectionHeading>
          <ol className="mt-6 space-y-4">
            {instructions.map((instruction) => (
              <li
                key={instruction.id}
                className="flex gap-4 rounded-lg border border-border bg-surface p-4"
              >
                <span
                  aria-hidden="true"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-surface-muted text-sm font-semibold text-foreground"
                >
                  {instruction.step}
                </span>
                <p className="text-sm text-foreground">{instruction.text}</p>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      {hasExamples ? (
        <section aria-labelledby="examples-heading">
          <SectionHeading id="examples-heading">Examples</SectionHeading>
          <ul className="mt-6 space-y-4">
            {examples.map((example) => (
              <li
                key={example.id}
                className="rounded-lg border border-border bg-surface p-5"
              >
                <h3 className="text-sm font-semibold text-foreground">
                  {example.title}
                </h3>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wide text-subtle-foreground">
                      Input
                    </p>
                    <pre className="mt-1 overflow-x-auto rounded-md bg-surface-muted p-3 text-xs text-foreground">
                      <code>{example.input}</code>
                    </pre>
                  </div>
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wide text-subtle-foreground">
                      Output
                    </p>
                    <pre className="mt-1 overflow-x-auto rounded-md bg-surface-muted p-3 text-xs text-foreground">
                      <code>{example.output}</code>
                    </pre>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {hasFaqs ? (
        <section aria-labelledby="faqs-heading">
          <SectionHeading id="faqs-heading">
            Frequently asked questions
          </SectionHeading>
          <dl className="mt-6 space-y-6">
            {faqs.map((faq) => (
              <div
                key={faq.id}
                className="rounded-lg border border-border bg-surface p-5"
              >
                <dt>
                  <h3 className="text-sm font-semibold text-foreground">
                    {faq.question}
                  </h3>
                </dt>
                <dd className="mt-2 text-sm text-muted-foreground">
                  {faq.answer}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}

      {hasReferences ? (
        <section aria-labelledby="references-heading">
          <SectionHeading id="references-heading">References</SectionHeading>
          <ul className="mt-6 space-y-2">
            {references.map((reference) => (
              <li key={reference.id}>
                <a
                  href={reference.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm text-primary underline decoration-primary/40 underline-offset-2 hover:text-primary-hover hover:decoration-primary-hover"
                >
                  {reference.title}
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}