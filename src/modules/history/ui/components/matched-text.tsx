import { cn } from "@/shared/ui/lib/utils"

import type { TextPart } from "../../domain/search-match"

interface MatchedTextProps {
  readonly parts: readonly TextPart[]
  readonly className?: string
}

/** Text cut to its box as TruncatedText is, with what a search matched lit. */
export function MatchedText({ parts, className }: MatchedTextProps) {
  return (
    <span className={cn("min-w-0 truncate", className)}>
      {parts.map(({ text, matched }, index) =>
        matched ? (
          // The pieces of one text never move: their order is a stable key.
          <mark
            key={index}
            className="rounded-xs bg-warning/30 text-foreground"
          >
            {text}
          </mark>
        ) : (
          text
        )
      )}
    </span>
  )
}
