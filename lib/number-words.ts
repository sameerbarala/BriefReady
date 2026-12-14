const small = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const tens = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const scales = { billion: 1_000_000_000, million: 1_000_000, thousand: 1000 };

function underThousand(words: string[]) {
  const hundreds = words[1] === "hundred" ? small.indexOf(words[0]) : 0;
  if (hundreds < 0 || hundreds > 9 || (!hundreds && words.includes("hundred"))) return;
  let rest = hundreds ? words.slice(2) : words;
  if (hundreds && rest[0] === "and") {
    if (rest.length === 1) return;
    rest = rest.slice(1);
  }
  if (!rest.length) return hundreds * 100;
  const digit = small.indexOf(rest[0]);
  if (rest.length === 1 && digit >= 0 && (!hundreds || digit > 0)) return hundreds * 100 + digit;
  const ten = tens.indexOf(rest[0]);
  const tail = rest.length === 1 ? 0 : small.indexOf(rest[1]);
  if (ten >= 0 && rest.length <= 2 && (rest.length === 1 || tail > 0 && tail < 10)) {
    return hundreds * 100 + (ten + 2) * 10 + tail;
  }
}

export function wordsToNumber(text: string) {
  if (!/^[a-z]+(?:[ -]+[a-z]+)*$/i.test(text)) return;
  const words = text.toLowerCase().split(/[ -]+/);
  let total = 0;
  let after = 0;
  let lastScale = Infinity;
  for (const [index, word] of words.entries()) {
    if (!Object.hasOwn(scales, word)) continue;
    const scale = scales[word as keyof typeof scales];
    const group = underThousand(words.slice(after, index));
    if (!group || scale >= lastScale) return;
    total += group * scale;
    after = index + 1;
    lastScale = scale;
  }
  let rest = words.slice(after);
  if (total && rest[0] === "and") rest = rest.slice(1);
  const final = underThousand(rest);
  if (final !== undefined && (rest.length || after === words.length)) return total + final;
}
