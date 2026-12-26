import test from 'node:test';
import assert from 'node:assert/strict';
import {auditPack} from '../src/price-audit.js';
test('equivalent units and separated costs',()=>{
 const r=auditPack("0.5kg\t20,000원 500g 12,000 5500 10% 0 500");
 assert.equal(r.profit,5500);
 assert.equal(r.percent.toFixed(2),"27.50");
 assert.equal(r.spread,8000);
});
test('impossible claim held',()=>assert.deepEqual(auditPack("2kg 6000 2kg 9000 500"),{weight:2000,spread:-3000,issue:"주장 이익이 판매가와 공급가 차액 초과"}));
test('missing costs not zero',()=>assert.equal(auditPack("1kg 20000 1kg 10000").profit,undefined));
test('inconsistent claim',()=>assert.match(auditPack("1kg 20000 1kg 10000 9000 10 0 0").issue,/불일치/));
test('loss after freight',()=>assert.equal(auditPack("1kg 20000 1kg 17000 - 10 2000 500").profit,-1500));
for(const line of ["10km 100 10kg 50","2kg 100 5kg 50","1kg 1,00 1kg 50","1kg 100 1kg 50 - 100 0 0","1kg 100 1kg 50 - 5 0","1kg 100 1kg 50 - 5 -1 0"])
 test(line,()=>assert.equal(auditPack(line).profit,undefined));
