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

/**
 * Text classifier interface. `explicit` means sexually explicit language.
 * None is configured yet; choosing one needs Mike's approval. With none,
 * nothing is held, because holding ordinary conversation would do more harm.
 */
export interface TextClassifier {
  readonly name: string;
  classify(text: string): Promise<'safe' | 'explicit' | 'unknown'>;
}

export class NoTextClassifier implements TextClassifier {
  readonly name = 'none';
  async classify(): Promise<'unknown'> {
    return 'unknown';
  }
}
