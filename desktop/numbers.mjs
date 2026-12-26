// Now and then a reader takes the sign in a number for another one or misses it, and is sure
// of it all the same: “12.50” was “12:50”, “12-50”, “12,50” or “1250”. One number alone does
// not show that. The other numbers of its column do.

const number = /^([^\p{L}\p{N}\s]{0,3})(\d(?:[\d.,:;•·*'’–-]*\d)?)([^\p{L}\p{N}\s]{0,3})$/u
const enough = 3 // So many numbers of a column must agree, and three of four of them.
const nearest = 12

function numberIn(word) {
  const [, before, digits, after] = number.exec(word.text) ?? []
  if (!digits) return []
  const groups = digits.split(/\D+/)
  const signs = digits.split(/\d+/).slice(1, -1)
  if (signs.some((sign) => sign.length > 1)) return []
  const inside = groups.slice(1, -1).every((group) => group.length === 3)
  const last = groups.at(-1).length
  const amount = !!signs.length && last <= 2 && inside && (signs.length === 1 || groups[0].length <= 3)
  const sign = amount ? signs.at(-1) : null
  const plain = signs.length === 1 && !/[^().,;|]/.test(before + after)
  const [first, second] = groups.map(Number)
  const time = amount && plain && last === 2 && second < 60
  // What was read can be right: “12:50” is a time, “24.12” a date and “10-20” a range. “3:99”,
  // “1,299:00” and “$12:50” are prices.
  const sense =
    amount &&
    plain &&
    ((sign === ':' && second < 60) ||
      (sign === '.' && first < 32 && second < 60) ||
      (/[-–]/.test(sign) && first < second))
  return [{ word, before, after, groups, signs, sign, time, sense }]
}

const beside = (a, b, edge) => Math.abs(edge(a) - edge(b)) < 0.5 * Math.min(a.h, b.h)
const sameSize = (a, b) => Math.min(a.h, b.h) > 0.6 * Math.max(a.h, b.h)
const over = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w
const middle = (o) => o.y + o.h / 2

// The next numbers above and below, when nearly all of them begin or end at the same place. A
// time in the heading of a bill can stand right above the sums by chance, but it is farther
// away from them than they are from each other.
function columnOf(one, numbers) {
  const away = (o) => Math.abs(middle(o.word) - middle(one.word))
  const near = numbers
    .filter((o) => sameSize(o.word, one.word) && over(o.word, one.word) && away(o) > 0.6 * one.word.h)
    .sort((a, b) => away(a) - away(b))
    .slice(0, nearest)
  const [right, left] = [(o) => o.x + o.w, (o) => o.x].map((edge) => near.filter((o) => beside(o.word, one.word, edge)))
  const column = right.length >= left.length ? right : left
  if (column.length < enough || column.length < near.length * 0.75) return []
  const heights = column.map((o) => middle(o.word)).sort((a, b) => a - b)
  const steps = heights.slice(1).map((y, i) => y - heights[i]).sort((a, b) => a - b)
  return away(column[0]) < 1.6 * steps[steps.length >> 1] ? column : []
}

const most = (list) => {
  const counts = new Map()
  for (const o of list) counts.set(o, (counts.get(o) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1])[0] ?? [null, 0]
}

// The sign before the decimals, or between hours and minutes, in the numbers of a column.
function signOf(column) {
  const signs = column.map((o) => o.sign).filter((sign) => /^[.,:]$/.test(sign))
  const colons = column.filter((o) => o.sign === ':')
  const prices = colons.filter((o) => !o.sense)
  // The reader has taken many points of these prices for colons. Scores (“102:98”) and scales
  // (“1:87”) have no other sign in their column.
  if (prices.length > 1 && prices.length >= colons.length / 5) {
    const [thousands] = most(prices.flatMap((o) => o.signs.slice(0, -1)).filter((o) => /[.,]/.test(o)))
    const [sign, count] = most(signs.filter((o) => o !== ':'))
    if (thousands) return { sign: thousands === '.' ? ',' : '.', sure: true }
    return { sign: count > 1 && count >= signs.length / 4 ? sign : null, sure: true }
  }
  const [sign, count] = most(signs)
  return { sign: count >= enough && count >= signs.length * 0.75 ? sign : null }
}

// A number that can be right as it was read changes only in a table whose rows have more numbers
// with the sign of the column, or in the middle of a long list. The time on a receipt stays, and
// so does a row of times in a comparison.
function fits(one, numbers) {
  const { column, rule } = one
  const row = numbers.filter((o) => o !== one && o.sign && Math.abs(middle(o.word) - middle(one.word)) < 0.5 * one.word.h)
  const alike = column.filter((o) => o.sign === rule.sign)
  const others = column.filter((o) => o.sign).length - alike.length
  if (others > column.length / 8 || row.some((o) => o.sign === one.sign && o.rule.sign !== one.sign)) return false
  const higher = alike.filter((o) => middle(o.word) < middle(one.word)).length
  return row.some((o) => o.sign === rule.sign) || (alike.length >= 6 && higher > 0 && higher < alike.length)
}

// “1250” is as wide as “12.50” when a sign is there that the reader has missed. In some fonts a 1
// is narrower than the other digits, so the second widest ones of the column count.
function hasRoom(one, alike) {
  if (alike.length <= enough || alike.length * 3 < one.column.length) return false
  const digits = (o) => o.groups.join('').length + 0.7 * (o.before + o.after).length
  const wide = (o) => o.word.w / (digits(o) + 0.5 * o.signs.length)
  return one.word.w > (digits(one) + 0.3) * alike.map(wide).sort((a, b) => b - a)[1]
}

// The same digits with the signs of the column, or null when they are right or unclear.
function written(one, numbers, exact) {
  const { groups, signs, column, rule } = one
  const { sign, sure } = rule
  if (!sign) return null
  if (sign === ':') {
    const times = column.filter((o) => o.sign === ':')
    const like = (hours) => times.some((o) => o.groups[0].length === hours.length)
    if (one.sign) return one.sign !== ':' && one.time && like(groups[0]) && fits(one, numbers) ? groups.join(':') : null
    const [, hours, minutes] = (!signs.length && /^(\d\d?)([0-5]\d)$/.exec(groups[0])) || []
    return exact && hours < 24 && like(hours) && hasRoom(one, times) ? hours + ':' + minutes : null
  }
  // “06:30”: no price begins with a zero and one more digit.
  if (one.sense && one.sign === ':' && /^0\d/.test(groups[0])) return null
  if (one.sense && one.sign !== sign && !sure && !fits(one, numbers)) return null
  const alike = column.filter((o) => o.sign === sign)
  const other = sign === '.' ? ',' : '.'
  const between = alike.flatMap((o) => o.signs.slice(0, -1)).filter((o) => o === other || /['’]/.test(o))
  const thousands = most(between)[0] ?? other
  if (one.sign) return groups.slice(0, -1).join(thousands) + sign + groups.at(-1)
  const [decimals, count] = most(alike.map((o) => o.groups.at(-1).length))
  const last = groups.at(-1)
  if (count < alike.length || last.length <= decimals) return null
  const split = () => [...groups.slice(0, -1), last.slice(0, -decimals)].join(thousands) + sign + last.slice(-decimals)
  // “52,24250”: three digits follow a thousands sign, never five.
  const whole = groups.slice(1, -1).every((group) => group.length === 3)
  if (signs.length) return whole && last.length === 3 + decimals ? split() : null
  // Percentages with one and with two decimals share a column, so “725%” can be 72.5% or 7.25%.
  const share = /%/.test(one.before + one.after)
  return exact && !share && hasRoom(one, alike) ? split() : null
}

// Gives numbers the signs that their column has. `words` have a text and a place in pixels. Only
// with exact widths a number can show that it has lost its sign.
export function rightSigns(words, exact = true) {
  const numbers = words.flatMap(numberIn)
  for (const one of numbers) one.column = columnOf(one, numbers)
  for (const one of numbers) one.rule = signOf(one.column)
  const right = numbers.map((one) => written(one, numbers, exact))
  numbers.forEach((one, i) => {
    if (right[i]) one.word.text = one.before + right[i] + one.after
  })
  return words
}
