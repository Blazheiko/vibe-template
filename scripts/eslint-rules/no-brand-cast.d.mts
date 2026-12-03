// Types for the frontend's eslint.config.ts, which type-checks its imports (feat-268).
import type { Rule } from 'eslint'

declare const noBrandCast: Rule.RuleModule
export default noBrandCast

/** feat-327: the modules allowed to brand a value (by a cast or a type predicate). */
export declare const CONSTRUCTOR_MODULES: readonly RegExp[]
/** feat-327: test files, where the rule reports nothing. */
export declare const TEST_FILES: readonly RegExp[]
