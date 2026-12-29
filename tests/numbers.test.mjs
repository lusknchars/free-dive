import test from 'node:test'
import assert from 'node:assert/strict'
import { rightSigns } from '../desktop/numbers.mjs'
import { readBoxes, roughly } from '../desktop/ocr.mjs'
import { toTsv } from '../desktop/system-ocr.mjs'

// A digit is 8 pixels wide and a sign 4.
const wide = (text) => [...text].reduce((sum, letter) => sum + (/[.,:'•]/.test(letter) ? 4 : 8), 0)
// A word that ends at `right`. In “12_50” the reader has missed a sign that is there.
const word = (text, right, y) => {
  const w = wide(text.replace('_', '.'))
  return { text: text.replace('_', ''), x: right - w, y, w, h: 12 }
}
// Rows of numbers, with their columns 120 pixels apart. An empty text leaves its place free.
const table = (rows, step = 24) =>
  rows.flatMap((row, i) =>
    row.split(' ').flatMap((text, j) => (text === '~' ? [] : [word(text, 100 + 120 * j, 40 + i * step)])),
  )
const signs = (rows, step) => {
  const words = rightSigns(table(rows, step))
  return rows.map((row) => row.split(' ').map((text) => (text === '~' ? text : words.shift().text)).join(' '))
}

test('a sign that the reader has misread or missed is the one of the column', () => {
  assert.deepEqual(
    signs(['12.50', '3:99', '177-30', '8,25', '1,299:00', '52,24250', '$14:20', '6•75', '7.10', '1.299.00', '23.05']),
    ['12.50', '3.99', '177.30', '8.25', '1,299.00', '52,242.50', '$14.20', '6.75', '7.10', '1,299.00', '23.05'],
  )
  assert.deepEqual(
    signs(['12,50', '3:99', '1.299:00', '5,40', '45.95', '1.048,20', '7,10', '99,00', '14,85']),
    ['12,50', '3,99', '1.299,00', '5,40', '45,95', '1.048,20', '7,10', '99,00', '14,85'],
  )
  assert.deepEqual(signs(["1'299:00", "2'450.50", "12'100.00", "1'080.75"]), ["1'299.00", "2'450.50", "12'100.00", "1'080.75"])
})

test('a lost sign shows in the width of the number', () => {
  assert.deepEqual(
    signs(['12.50', '3.99', '12_50', '8.25', '1250', '7.10', '1_45', '2,250_00', '2026', '6.30']),
    ['12.50', '3.99', '12.50', '8.25', '1250', '7.10', '1.45', '2,250.00', '2026', '6.30'],
  )
  assert.deepEqual(
    signs(['10:15', '10_15', '09:30', '2015', '08:45', '20_15', '12:00', '18_75']),
    ['10:15', '10:15', '09:30', '2015', '08:45', '20:15', '12:00', '1875'],
  )
  // A 1 is narrow in many fonts, so “4800” is wider than the numbers around it.
  const narrow = ['12.10', '4.80', '21.10', '4800', '6.99', '11.40', '3_80'].map((text, i) => {
    const w = [...text].reduce((sum, letter) => sum + ({ 1: 6, '.': 4, _: 4 }[letter] ?? 8.2), 0)
    return { text: text.replace('_', ''), x: 100 - w, y: 40 + i * 24, w, h: 12 }
  })
  assert.deepEqual(rightSigns(narrow).map((o) => o.text), ['12.10', '4.80', '21.10', '4800', '6.99', '11.40', '3.80'])
  // “725%” is 72.5% or 7.25%, and columns of percentages have both.
  const shares = ['12.5%', '23.5%', '7_25%', '18.0%', '61.5%', '40_5%', '23-5%', '9.5%']
  assert.deepEqual(signs(shares), ['12.5%', '23.5%', '725%', '18.0%', '61.5%', '405%', '23.5%', '9.5%'])
  // Some readers know the width of a word only roughly.
  const rough = table(['12.50', '3.99', '12_50', '8.25', '3:99', '7.10', '22,24250'])
  const texts = rightSigns(rough, false).map((o) => o.text)
  assert.deepEqual(texts, ['12.50', '3.99', '1250', '8.25', '3.99', '7.10', '22,242.50'])
})

test('a colon that could stand in a time is a point in a table of prices and in a long list of them', () => {
  assert.deepEqual(signs(['2 6.25 12:50', '1 3.40 3.40', '3 5.00 15.00', '1 8.15 8.15']), [
    '2 6.25 12.50',
    '1 3.40 3.40',
    '3 5.00 15.00',
    '1 8.15 8.15',
  ])
  // The times beside them have a column of their own.
  const day = signs(['08:00 6.25 12:50', '09:30 3.40 3.40', '11:15 5.00 15.00', '12:45 8.15 8.15'])
  assert.equal(day[0], '08:00 6.25 12.50')
  assert.deepEqual(signs(['3.10', '4.20', '5.30', '12:50', '6.40', '7.55', '8.65'])[3], '12.50')
  // So many of them cannot be times that all of them are prices.
  assert.deepEqual(signs(['12:50', '3:99', '18.00', '7:95', '14:20', '6.10', '5:75', '9.40']), [
    '12.50',
    '3.99',
    '18.00',
    '7.95',
    '14.20',
    '6.10',
    '5.75',
    '9.40',
  ])
})

test('a point becomes a colon only in a table of times', () => {
  assert.deepEqual(signs(['08:00 16:30', '09.15 17:45', '10:00 18:00', '11:30 19:15']), [
    '08:00 16:30',
    '09:15 17:45',
    '10:00 18:00',
    '11:30 19:15',
  ])
})

test('a number that can be right as it was read stays', () => {
  for (const [what, rows, step] of [
    ['the time on a receipt', ['12:50', '3.50', '4.20', '7.70', '1.46', '9.16', '10.00', '0.84']],
    ['the date on a receipt', ['24.12', '3,50', '4,20', '7,70', '1,46', '9,16', '10,00', '0,84']],
    ['a time far above the sums', ['12:50 6.25', '~ ~', '~ ~', '4.20 1.40', '7.70 7.70', '1.46 1.46', '9.16 9.16']],
    ['the numbers of a run', ['10.02', '52:13', '11.52', '5:12', '45.00']],
    ['a row of times in a comparison', ['1.25 1.40', '12:30 11:15', '999.00 899.00', '13.30 14.00', '1.55 1.61']],
    ['… also in a long one', ['1.25 1.40', '3.10 3.20', '12:30 11:15', '9.00 8.00', '13.30 14.00', '1.55 1.61', '2.75 2.80']],
    ['times with a zero in front', ['01.00', '06:30', '11.00', '05.15', '09.30', '02.45', '07.10', '08.00', '04.20', '03.50']],
    ['the hours of a day', ['08:00', '12:00', '0.50', '12:30', '16:30', '8.00']],
    ['… in a table', ['08:00 08:15', '12:00 12:00', '0.50 0.50', '12:30 12:30', '16:30 17:00', '8.00 8.15']],
    ['scores', ['102:98', '89:76', '95:88', '77:71', '110:104']],
    ['scores and one slip', ['102:98', '89:76', '95.88', '77:71', '110:104', '99:97']],
    ['scales', ['1:87', '1:72', '1:48', '1:160', '1:35']],
    ['one range among prices', ['9.99', '10-20', '12.50', '14.75', '8.25']],
    ['ranges', ['10-20', '20-30', '30-40', '50-20', '40-50']],
    ['dates', ['24.12.2026', '1.1.2027', '6.1.2027', '15.11.2026']],
    ['versions', ['1.10', '1.9', '2.0.1', '1.12.3', '0.9']],
    ['whole numbers', ['12.50', '1250', '7.25', '8.10', '30', '4500', '9.99']],
    ['thousands', ['1,250', '3,400', '12.50', '900', '18,000']],
    ['one number alone', ['12:50 3-99 1,299:00']],
    ['too few others', ['3:99', '4.20', '5.10']],
  ])
    assert.deepEqual(signs(rows, step), rows, what)
})

test('numbers that do not stand in one column say nothing about each other', () => {
  const at = (text, x, y, h = 12) => ({ text, x, y, w: wide(text), h })
  const loose = [at('3:99', 60, 40), at('4.20', 90, 64), at('5.10', 20, 88), at('16.35', 48, 112), at('2.00', 75, 136)]
  assert.equal(rightSigns(loose)[0].text, '3:99')
  // A large number above small ones is a heading.
  const sums = ['4.20', '5.10', '6.35', '2.00'].map((text, i) => at(text, 60, 64 + i * 24))
  const heading = [at('3:99', 60, 20, 30), ...sums]
  assert.equal(rightSigns(heading)[0].text, '3:99')
})

test('the labels of a screen have the right signs', () => {
  const names = ['Tea', 'Coffee', 'Cake', 'Rice', 'Milk', 'Bread', 'Total']
  const rows = ['3:99', '4.20', '5.75', '1_25', '2.10', '12.10', '29.39'].map((sum, i) => [names[i], sum])
  const lines = rows.map(([name, sum], i) => [
    { text: name, x: 20, y: 40 + i * 24, w: 40, h: 12, confidence: 100 },
    { ...word(sum, 200, 40 + i * 24), confidence: 100 },
  ])
  const texts = (note) => readBoxes(toTsv(lines, 400, 300, note)).map((o) => o.text)
  const sums = (note) => texts(note).filter((text) => /\d/.test(text))
  assert.deepEqual(sums(), ['3.99', '4.20', '5.75', '1.25', '2.10', '12.10', '29.39'])
  assert.deepEqual(sums(roughly), ['3.99', '4.20', '5.75', '125', '2.10', '12.10', '29.39'])
})
