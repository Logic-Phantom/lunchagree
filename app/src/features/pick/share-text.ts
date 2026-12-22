/** 랜덤으로 뽑은 식당을 동료에게 보내는 문구. 식당 이름과 앱 링크만 넣는다 — 거리·주소·내 위치는 넣지 않는다(D-041). */
export function pickShareText(placeName: string, appLink: string): string {
  return `점심합의 - 같이 정하는 오늘 점심\n오늘 점심 '${placeName}' 어때요?\n${appLink}`;
}
