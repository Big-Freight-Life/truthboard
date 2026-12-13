/** Separate interface for text generation. Generated text requires independent validation. */
export interface TextGenerator {
  generate(request: { task: "receipt" | "summary" | "explanation" | "weight-justification"; state: string }): Promise<string>;
}
