import type { ClassifierVerdict } from '@noodl/shared';

/**
 * Image classifier interface (decision D7). No classifier is configured yet;
 * choosing one needs Mike's approval (cost and data-processing implications).
 * Without one every verdict is `unknown`, which the consent policy treats
 * conservatively.
 */
export interface ImageClassifier {
  readonly name: string;
  classify(image: Buffer, mimeType: string): Promise<ClassifierVerdict>;
}

export class NoClassifier implements ImageClassifier {
  readonly name = 'none';

  async classify(): Promise<ClassifierVerdict> {
    return 'unknown';
  }
}
