// Makes the figures inside a sentence stand out: counts, percentages, amounts
// and durations ("320k", "22%", "18 days") are set in a stronger weight.

const FIGURE =
  /(\d+(?:[.,:]\d+)*(?:\s?(?:%|[kmx]\b))?(?:\s(?:days?|weeks?|months?|quarters?|years?|hours?|people|points?|sessions?|tickets?|engineers?|agents?|accounts?|contractors?|departures?)\b)?)/gi

export function Emph({ text }: { text: string }) {
  // split() with one capture group puts every match at an odd index.
  const parts = text.split(FIGURE)
  return (
    <>
      {parts.map((part, i) =>
        i % 2 ? (
          <strong key={i} className="num">
            {part}
          </strong>
        ) : (
          part
        ),
      )}
    </>
  )
}
