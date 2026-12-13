/** Inputs must already be masked. The denylist stays local and is never sent. */
function normalize(value: string) {
  return value.normalize("NFKC").replace(/\p{Default_Ignorable_Code_Point}/gu, "").toLowerCase();
}

function checkedText(text: string, hiddenTerms: readonly string[]) {
  const normalized = normalize(text);
  if (/\b(?:[a-z][a-z\d+.-]*:\/\/|www\.)|[\w.+-]+@[\w.-]+|\b[a-z\d-]+\.[a-z]{2,}\b/i.test(normalized) ||
      hiddenTerms.some((term) => !term.trim() || normalized.includes(normalize(term)))) {
    throw new Error("Judgment state contains restricted text");
  }
  return text;
}

export function supportState(input: { excerpt: string; claim: string }, hiddenTerms: readonly string[]) {
  return { excerpt: checkedText(input.excerpt, hiddenTerms), claim: checkedText(input.claim, hiddenTerms) };
}

export function jobTextState(input: { jobText: string }, hiddenTerms: readonly string[]) {
  return { jobText: checkedText(input.jobText, hiddenTerms) };
}

export function rubricState(input: { excerpt: string }, hiddenTerms: readonly string[]) {
  return { excerpt: checkedText(input.excerpt, hiddenTerms) };
}

export function summaryState(input: { line: string }, hiddenTerms: readonly string[]) {
  return { line: checkedText(input.line, hiddenTerms) };
}
