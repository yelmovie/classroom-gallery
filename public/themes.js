export const DEFAULT_THEME = 'christmas';
export const INKS = ['#fff6df', '#203047', '#df4c67', '#ffc352', '#62dbb9', '#689afe', '#a964cb'];

export const THEMES = {
  christmas: {
    id: 'christmas', name: '크리스마스', title: '별빛을 나누는 밤',
    exhibitZones: { snow_path: '눈길', tree: '전나무 광장', window: '창가 골목' },
    date: '12월 25일', topic: '나눔과 배려',
    question: '친구의 겨울을 따뜻하게 해 줄 작은 행동은 무엇일까요?',
    context: '서로에게 마음을 나누는 방법을 떠올려 봐요. 내가 할 수 있는 작은 행동 하나를 겨울 장식에 담아요.',
    discussion: '친구의 그림에서 어떤 마음이 보이나요? 이번 주 우리 반에서 한 가지를 함께 실천해 봐요.',
    colors: ['#bd3f55', '#408b74', '#dfaa55'],
    symbol: 'tree', image: '/art/christmas.jpg',
    templates: [
      { id: 'tree', label: '전나무', color: '#408b74' },
      { id: 'ornament', label: '장식 구슬', color: '#dfaa55' },
      { id: 'mitten', label: '벙어리장갑', color: '#bd3f55' },
    ],
  },
  halloween: {
    id: 'halloween', name: '할로윈', title: '낯선 축제의 불빛',
    exhibitZones: { snow_path: '호박길', tree: '등불 광장', window: '공방 골목' },
    date: '10월 31일', topic: '문화 다양성',
    question: '다른 나라의 축제에서 어떤 모습이 눈에 띄나요?',
    context: '호박 등과 분장처럼 할로윈에서 볼 수 있는 모습을 살펴봐요. 새롭게 알게 된 풍습 하나를 그림에 담아요.',
    discussion: '우리에게 익숙한 명절이나 축제에도 비슷한 풍습이 있나요? 서로 닮은 점과 다른 점을 찾아봐요.',
    colors: ['#dc8350', '#a282c3', '#789d79'],
    symbol: 'pumpkin', image: '/art/halloween.jpg',
    templates: [
      { id: 'pumpkin', label: '호박 등', color: '#dc8350' },
      { id: 'ghost', label: '꼬마 유령', color: '#a282c3' },
      { id: 'moon', label: '초승달', color: '#789d79' },
    ],
  },
  chuseok: {
    id: 'chuseok', name: '추석', title: '달빛 아래 고마운 마음',
    exhibitZones: { snow_path: '들녘길', tree: '달맞이 마당', window: '한옥 뒤뜰' },
    date: '음력 8월 15일', topic: '수확과 감사',
    question: '우리 식탁에 음식이 오기까지 누가 어떤 일을 했을까요?',
    context: '농부, 음식을 나르는 사람, 요리하는 사람을 떠올려 봐요. 고마운 사람이나 기억하고 싶은 풍경을 그려요.',
    discussion: '그림 속에 등장하는 사람들의 일이 어떻게 서로 이어지는지 이야기해 봐요.',
    colors: ['#edbd72', '#bd7e90', '#7b9d96'],
    symbol: 'fullmoon', image: '/art/chuseok.jpg',
    templates: [
      { id: 'fullmoon', label: '보름달', color: '#edbd72' },
      { id: 'songpyeon', label: '송편', color: '#7b9d96' },
      { id: 'rabbit', label: '달토끼', color: '#bd7e90' },
    ],
  },
  hangeul: {
    id: 'hangeul', name: '한글날', title: '말이 피어나는 뜰',
    exhibitZones: { snow_path: '은행나무길', tree: '집현전 연구뜰', window: '글 나눔 마루' },
    date: '10월 9일', topic: '한글과 소통',
    question: '꼭 간직하고 싶은 우리말은 무엇인가요?',
    context: '좋아하는 우리말을 하나 골라 봐요. 그 말에서 떠오르는 느낌을 한글 자음 도안에 표현해요.',
    discussion: '다른 친구가 고른 말과 그 뜻을 나눠 봐요. 우리말이 없었다면 마음을 전할 때 어떤 점이 어려웠을까요?',
    colors: ['#bf7957', '#6aa998', '#d1a857'],
    symbol: 'giyeok', image: '/art/hangeul.jpg',
    templates: [
      { id: 'giyeok', label: 'ㄱ 기역', color: '#bf7957' },
      { id: 'nieun', label: 'ㄴ 니은', color: '#6aa998' },
      { id: 'hieut', label: 'ㅎ 히읗', color: '#d1a857' },
    ],
  },
};
