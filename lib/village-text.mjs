import { HttpError } from './gallery.mjs';

const CHAT_LENGTH = 60;

const INITIAL = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const MEDIAL = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
const FINAL = 'ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ';

function comparableText(text) {
  const letters = text.normalize('NFKD').toLowerCase().match(/[\p{L}\p{N}]/gu) ?? [];
  return letters.map((letter) => {
    if (letter >= '\u1100' && letter <= '\u1112') return INITIAL[letter.charCodeAt(0) - 0x1100];
    if (letter >= '\u1161' && letter <= '\u1175') return MEDIAL[letter.charCodeAt(0) - 0x1161];
    if (letter >= '\u11a8' && letter <= '\u11c2') return FINAL[letter.charCodeAt(0) - 0x11a8];
    return letter;
  }).join('');
}

const BLOCKED_WORDS = [
  '씨발', '시발', '씨벌', '시벌', '씨팔', '시팔', '씨빨', '시빨', '씨바', '씨파', '씹새끼',
  '좆', '좃', 'ㅈ같', '존나', '졸라', '지랄', '염병', '개새끼', '개쉐끼', '개색끼',
  '새퀴', '새키', '병신', '븅신', '개년', '개놈', '미친놈', '미친년', '쌍놈', '쌍년', '썅', '닥쳐',
  'fuck', 'fck', 'shit', 'bitch', 'asshole', 'stfu', 'bastard', 'dickhead', 'cunt',
].map(comparableText);
const JAMO_BLOCKED = ['ㅅㅂ', 'ㅆㅂ', 'ㅈㄹ', 'ㅈㄴ', 'ㅂㅅ'].map(comparableText);
const SCHOOL_TERMS = ['시발점', '시발역', '시발지'].map(comparableText);

export function cleanChat(value) {
  if (typeof value !== 'string' || value.length > CHAT_LENGTH * 4) {
    throw new HttpError(422, '대화는 60자까지 쓸 수 있어요.');
  }
  const text = value.normalize('NFKC')
    .replace(/[\p{Cc}\p{Cf}]/gu, (character) => /\s/u.test(character) ? ' ' : character === '\u200d' ? character : '')
    .replace(/\s+/gu, ' ').trim();
  if (!text.replace(/\p{Default_Ignorable_Code_Point}/gu, '')) {
    throw new HttpError(422, '보낼 말을 적어 주세요.');
  }
  if ([...text].length > CHAT_LENGTH) throw new HttpError(422, '대화는 60자까지 쓸 수 있어요.');

  const key = comparableText(text);
  let comparable = key;
  for (const term of SCHOOL_TERMS) comparable = comparable.replaceAll(term, '~');
  // Check abbreviations only in manually typed jamo, so ordinary syllables such as 수업 시작 do not match.
  const standaloneJamo = text.replace(/[^\p{L}\p{N}]/gu, '')
    .match(/[\u1100-\u11ff\u3130-\u318f]+/gu)?.map(comparableText) ?? [];
  const blocked = BLOCKED_WORDS.some((word) => comparable.includes(word)) || comparable === comparableText('씹') ||
    standaloneJamo.some((run) => JAMO_BLOCKED.some((word) => run.includes(word)));
  return { text, blocked, key: key || text.replace(/\s+/gu, '') };
}
