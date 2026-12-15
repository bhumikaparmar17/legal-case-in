/**
 * Lightweight offline English -> Bengali phonetic transliterator
 * for client names, addresses, and chamber labels on TV Display.
 */

const EXACT_WORD_MAP = {
  anupam: 'অনুপম',
  maity: 'মাইতি',
  contai: 'কাঁথি',
  ramnagar: 'রামনগর',
  purba: 'পূর্ব',
  medinipur: 'মেদিনীপুর',
  kolkata: 'কলকাতা',
  indore: 'ইন্দোর',
  pratibha: 'প্রতিভা',
  prerna: 'প্রেরণা',
  advocate: 'অ্যাডভোকেট',
  court: 'কোর্ট',
  high: 'হাই',
  district: 'জেলা',
  judges: 'জজ',
  chambers: 'চেম্বার',
  chamber: 'চেম্বার',
  office: 'অফিস',
  today: 'আজ',
  legal: 'আইনি',
  consultation: 'পরামর্শ',
  consultancy: 'পরামর্শ',
  bail: 'জামিন',
  case: 'মামলা',
  urgent: 'জরুরি',
  emergency: 'জরুরি',
  conference: 'সাধারণ',
  waiting: 'অপেক্ষমাণ',
  sk: 'শেখ',
  md: 'মোহাম্মদ',
}

const CONSONANTS = [
  ['chh', 'ছ'],
  ['ksh', 'ক্ষ'],
  ['sh', 'শ'],
  ['ch', 'চ'],
  ['th', 'থ'],
  ['dh', 'ধ'],
  ['ph', 'ফ'],
  ['bh', 'ভ'],
  ['kh', 'খ'],
  ['gh', 'ঘ'],
  ['jh', 'ঝ'],
  ['ng', 'ং'],
  ['b', 'ব'],
  ['c', 'ক'],
  ['d', 'দ'],
  ['f', 'ফ'],
  ['g', 'গ'],
  ['h', 'হ'],
  ['j', 'জ'],
  ['k', 'ক'],
  ['l', 'ল'],
  ['m', 'ম'],
  ['n', 'ন'],
  ['p', 'প'],
  ['q', 'ক'],
  ['r', 'র'],
  ['s', 'স'],
  ['t', 'ত'],
  ['v', 'ভ'],
  ['w', 'ও'],
  ['x', 'ক্স'],
  ['y', 'য়'],
  ['z', 'জ'],
]

const VOWELS_INIT = [
  ['aa', 'আ'],
  ['ee', 'ঈ'],
  ['oo', 'উ'],
  ['ai', 'ঐ'],
  ['au', 'ঔ'],
  ['ou', 'ঔ'],
  ['a', 'অ'],
  ['e', 'এ'],
  ['i', 'ই'],
  ['o', 'ও'],
  ['u', 'উ'],
]

const VOWELS_MATRA = [
  ['aa', 'া'],
  ['ee', 'ী'],
  ['oo', 'ূ'],
  ['ai', 'ৈ'],
  ['au', 'ৌ'],
  ['ou', 'ৌ'],
  ['a', 'া'],
  ['e', 'ে'],
  ['i', 'ি'],
  ['o', 'ো'],
  ['u', 'ু'],
]

function matchPrefix(str, idx, table) {
  for (let i = 0; i < table.length; i += 1) {
    const [key, val] = table[i]
    if (str.startsWith(key, idx)) {
      return [key, val]
    }
  }
  return null
}

function transliterateWord(word) {
  if (!word) return ''
  // Already contains Bengali characters
  if (/[\u0980-\u09FF]/.test(word)) return word
  // Keep pure numbers / punctuation as-is
  if (!/[a-zA-Z]/.test(word)) return word

  const lower = word.toLowerCase()
  if (EXACT_WORD_MAP[lower]) return EXACT_WORD_MAP[lower]

  let out = ''
  let i = 0
  let prevWasConsonant = false

  while (i < lower.length) {
    const ch = lower[i]

    if (!/[a-z]/.test(ch)) {
      out += word[i]
      prevWasConsonant = false
      i += 1
      continue
    }

    // Handle 'pr' / 'tr' / 'kr' / 'br' / 'dr' / 'gr' / 'sr' conjuncts cleanly
    if (
      prevWasConsonant &&
      ch === 'r' &&
      i > 0 &&
      /[bcdfgjkpt]/.test(lower[i - 1])
    ) {
      out += '্র'
      prevWasConsonant = true
      i += 1
      continue
    }

    // Check vowels
    const vMatch = prevWasConsonant
      ? matchPrefix(lower, i, VOWELS_MATRA)
      : matchPrefix(lower, i, VOWELS_INIT)

    if (vMatch) {
      const [key, val] = vMatch
      // Inherent 'a' after a consonant (except final 'a' when word ends in 'a' like Pratibha -> প্রতিভা)
      if (prevWasConsonant && key === 'a') {
        const isWordEnd = i + 1 === lower.length
        if (isWordEnd) {
          out += 'া'
        }
      } else {
        out += val
      }
      prevWasConsonant = false
      i += key.length
      continue
    }

    // Check consonants
    const cMatch = matchPrefix(lower, i, CONSONANTS)
    if (cMatch) {
      const [key, val] = cMatch
      // Common nasal conjunct before d/t/k/g/b/p (e.g. Indore -> ইন্দোর, Ananda -> আনন্দ)
      if (
        prevWasConsonant &&
        i > 0 &&
        lower[i - 1] === 'n' &&
        /[dtkgbp]/.test(ch)
      ) {
        out += '্' + val
      } else if (
        prevWasConsonant &&
        i > 0 &&
        lower[i - 1] === ch &&
        key.length === 1
      ) {
        // Double letter like 'tt', 'll', 'mm'
        out += '্' + val
      } else {
        out += val
      }
      prevWasConsonant = key !== 'ng'
      i += key.length
      continue
    }

    out += word[i]
    prevWasConsonant = false
    i += 1
  }

  return out
}

export function transliterateToBengali(text) {
  if (!text) return ''
  const str = String(text)
  if (/[\u0980-\u09FF]/.test(str)) return str
  // Split preserving whitespace and punctuation tokens
  return str
    .split(/(\s+|[,./()\-:;&]+)/)
    .map((part) => (/^[a-zA-Z]+$/.test(part) ? transliterateWord(part) : part))
    .join('')
}
