import test from "node:test";
import assert from "node:assert/strict";
import {skuBasis} from "../src/quote-basis.js";
import {evidenceFor} from "../src/supplier-evidence.js";
const date="2026-12-18",p={id:1,name:"가상 사과",option:"1kg"},s={id:2,name:"가상 도매"};
const gap={producer:"A",number:"TEST",item:"사과",start:date,end:date,scopeChecked:true};
const row={productKey:"product-1",supplierId:"2",supplierName:s.name,date,basis:skuBasis(p),producer:"A",item:"사과",gap};
const check=(rows)=>evidenceFor(rows,p,s,date);
test("기간 양끝 포함, 운영 독립",()=>assert.equal(check([row]),"GAP 입력 자료 일치 · 택배 출고 미확인 · 산지 검수 미확인 · 지연 통보 미확인 · 보상 조건 미확인"));
test("인증과 미검수 병기",()=>assert.match(check([{...row,inspection:false}]),/일치.*산지 검수 미충족/));
test("운영 확인은 인증 대체 불가",()=>assert.match(check([{...row,gap:null,inspection:true,parcel:true,notice:true,claims:true}]),/자료 없음.*4항목/));
test("중복",()=>assert.match(check([row,row]),/중복/));
for(const [k,change,msg] of [
 ["만료",{start:"2026-01-01",end:"2026-12-17"},"만료"],["시작 전",{start:"2026-12-19",end:"2027-01-01"},"기간 전"],
 ["날짜",{start:"2026-02-30"}],["품목",{item:"배"}],["생산자",{producer:"X"}],["범위",{scopeChecked:"true"}],["번호",{number:" "}]
])test(k,()=>assert.ok(check([{...row,gap:{...gap,...change}}]).includes(msg??"재확인")));
test("다른 공급처",()=>assert.match(check([{...row,supplierId:"1"}]),/미등록/));
test("이전 자료",()=>assert.match(check([{...row,date:"2026-12-17"}]),/당일/));
test("다른 규격",()=>assert.match(check([{...row,basis:{...row.basis,option:"2kg"}}]),/불일치/));
