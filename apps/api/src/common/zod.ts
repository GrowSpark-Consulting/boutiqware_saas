import { PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';

/** @Body(new Zod(schema)) — validates and returns the parsed value (ZodError -> 400 via ErrorFilter). */
export class Zod<T> implements PipeTransform {
  constructor(private readonly schema: ZodType<T>) {}
  transform(value: unknown): T {
    return this.schema.parse(value ?? {});
  }
}
