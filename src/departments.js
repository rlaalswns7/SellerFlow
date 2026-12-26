export const departments = [
  {name:"AI 상품 발굴 센터",icon:"◈",scope:"catalog",access:"상품 연결",subtitle:"후보·시세·경쟁·품질을 비교하고 판매할 품목을 고릅니다."},
  {name:"AI 등록 시기 연구소",icon:"◷",scope:"growth",access:"상품 연결",subtitle:"제철·출하 시기·수요 근거를 검토하고 등록 시점을 정합니다."},
  {name:"AI 수익화 센터",icon:"₩",scope:"finance",access:"정산 분석",subtitle:"상품별 마진, 원가 변경, 정산 손익과 운전자금을 비교합니다."},
  {name:"AI 농장 발주 센터",icon:"▤",scope:"fulfillment",access:"발주 관리",subtitle:"농장 견적과 공급량, 발주 대기, 공급자 접수 상태를 함께 봅니다."},
  {name:"AI 물류 관제 센터",icon:"◇",scope:"shipping",access:"운송장 관리",subtitle:"출고 지연, 송장 미수신, 등록 전 오류를 확인합니다."},
  {name:"AI 고객 응대 센터",icon:"◌",scope:"support",access:"CS 관리",subtitle:"미답변 문의와 반품·교환·오배송 등 반복 원인을 점검합니다."},
  {name:"AI 판매 성장 연구소",icon:"↗",scope:"growth",access:"성과 분석",subtitle:"광고비, 판매 성과, 상품 소개와 개선 후보를 검토합니다."},
  {name:"AI 감사·품질관리 센터",icon:"◎",scope:"audit",access:"자동 처리 현황",subtitle:"실행 전 검증, 보류 원인, 재시도와 발주·송장 모의 검증을 확인합니다."},
  {name:"AI 채널 운영 센터",icon:"⇄",scope:"catalog",access:"판매 채널",subtitle:"공통 상품, 마켓별 등록 준비와 판매 채널 상태를 관리합니다."},
];

export function departmentFor(name) {
  return departments.find(department=>department.name===name);
}
