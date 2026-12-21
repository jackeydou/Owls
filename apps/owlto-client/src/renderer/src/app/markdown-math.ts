import { createMathPlugin } from '@streamdown/math'
import 'katex/dist/katex.min.css'
import './markdown-math.css'

/**
 * KaTeX for `$…$` and `$$…$$` in rendered Markdown. Single dollars are on because agents
 * write inline math that way; `remarkMathSpans` turns prices back into text.
 */
export const math = createMathPlugin({ singleDollarTextMath: true })
