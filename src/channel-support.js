// Adapter coverage only. This table grants no account or execution permissions.
const wing=Object.freeze(["purchase","invoice","reply","refund"]);
export const channels=Object.freeze([
  {id:"coupang",name:"쿠팡",status:"주문 수집 · 조건부 발주·송장·답변·단순변심 환불 · 신규 상품 등록 미지원",actions:wing},
  {id:"naver",name:"네이버 스마트스토어",status:"승인 후 재고 0 등록 · 주문 및 문의 조회 · 자동발주·송장·답변 전송·환불 미지원",actions:Object.freeze(["register-naver"])},
  ...[["gmarket","G마켓"],["auction","옥션"],["11st","11번가"],["temu","테무"]].map(([id,name])=>({
    id,name,status:id==="temu"?"글로벌 상품 단건 조회 · 실연결 미검증":id==="11st"?"상품 단건 조회 실험용 · 공식 규격 재확인 필요":"ESM 승인 규격 또는 중계 서버 필요 · 실연결 미검증",actions:Object.freeze([])
  }))
].map(Object.freeze));
export function supports(source,action){
  return channels.find(c=>c.id===source)?.actions.includes(action)===true;
}
