import type { Request, Response, NextFunction } from "express";
import { ZodError, type ZodTypeAny } from "zod";

type Part = "body" | "query" | "params";

/** Validates and replaces req[part] with the parsed value. */
export function validate(schema: ZodTypeAny, part: Part = "body") {
  return (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = schema.parse(req[part]);
      // Express 4 allows reassigning body/query/params.
      (req as any)[part] = parsed;
      next();
    } catch (err) {
      if (err instanceof ZodError) {
        return res.status(422).json({
          error: "Validation failed",
          details: err.flatten().fieldErrors,
        });
      }
      next(err);
    }
  };
}
