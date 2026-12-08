import { writeFileSync } from 'fs';

const esc = (s) => s.replace(/'/g, "''");

// Each entry: [question, keywords csv, category] — '|' alternatives removed by design; pick primary keywords
const Q = [];
const add = (q, k, c) => Q.push([q, k.split(',').map((s) => s.trim().replace(/\|.*$/, '')).filter(Boolean), c]);

// HEALTH (55)
[
 ['What is the typical initial waiting period for a new health insurance policy?','30 days','health'],
 ['How long is the standard waiting period for pre-existing diseases in health insurance?','36,pre-existing','health'],
 ['What is the waiting period for maternity coverage in most health policies?','24 months,maternity','health'],
 ['What is free-look period for a health insurance policy?','15,free look','health'],
 ['What is a family floater health policy?','floater,family,shared sum insured','health'],
 ['What does cashless hospitalisation mean?','network,hospital,cashless','health'],
 ['What is a TPA in health insurance?','third party administrator,tpa','health'],
 ['What is a no-claim bonus in health insurance?','no claim,cumulative,sum insured','health'],
 ['What is a super top-up health plan?','deductible,top-up','health'],
 ['What is a deductible in health insurance?','deductible,pay,claim','health'],
 ['What is co-pay in health insurance?','co-pay,share,expense','health'],
 ['What is room rent sub-limit in health insurance?','room rent,sub-limit,limit','health'],
 ['What is restoration benefit in health insurance?','restoration,sum insured,reinstated','health'],
 ['What is domiciliary treatment coverage?','domiciliary,home,treatment','health'],
 ['What is day-care treatment in health insurance?','day-care,24 hours,procedure','health'],
 ['What is pre-hospitalisation and post-hospitalisation coverage?','pre-hospitalisation,post-hospitalisation','health'],
 ['What is organ donor coverage in health insurance?','organ,donor','health'],
 ['What is AYUSH coverage in health insurance?','ayush,ayurveda,alternative','health'],
 ['What is cumulative bonus in health insurance?','cumulative bonus,sum insured','health'],
 ['What is health insurance portability?','portability,switch,waiting','health'],
 ['When should portability be requested before renewal?','30,days,before','health'],
 ['What happens if a health policy lapses beyond grace period?','grace,lapse,waiting','health'],
 ['What is the grace period for health insurance renewal?','30 days,grace','health'],
 ['What is a critical illness rider?','critical illness,lump sum','health'],
 ['What is a personal accident cover?','accident,disability,compensation','health'],
 ['Is cosmetic surgery covered in health insurance?','cosmetic,not covered,excluded','health'],
 ['Are OPD expenses covered in standard health insurance?','opd,usually not,add-on','health'],
 ['What is moratorium period in health insurance?','moratorium,months,claims','health'],
 ['What documents are needed for health insurance reimbursement claim?','bills,discharge,documents','health'],
 ['What is pre-authorisation in cashless claims?','pre-authorisation,tpa,planned','health'],
 ['How fast should emergency cashless pre-authorisation be processed?','24 hours,emergency','health'],
 ['What is the IRDAI timeline for health claim settlement decision?','30 days,settle|45 days','health'],
 ['What happens to waiting period credit when porting health insurance?','credit,carried,waiting','health'],
 ['What is a health insurance network hospital?','network,agreement,cashless','health'],
 ['What is health premium loading?','loading,premium,higher risk','health'],
 ['Can a health insurer reject a proposal for non-disclosure?','non-disclosure,reject,verify','health'],
 ['What is the maximum entry age for senior citizen health plans?','senior,entry age','health'],
 ['What is the Ayushman Bharat scheme?','government,golden card,pmjay','health'],
 ['What is group health insurance?','group,employer,cover','health'],
 ['What is a preventive health check-up benefit?','health check,preventive','health'],
 ['What is waiver of restoration in health insurance?','restoration,waiver','health'],
 ['What is the difference between individual and floater cover?','individual,floater,difference','health'],
 ['What is a disease-specific sub-limit?','sub-limit,specific,disease','health'],
 ['What are permanent exclusions in a health policy?','permanent,excluded,never','health'],
 ['What is consumables coverage in health insurance?','consumables,gloves,syringes','health'],
 ['What is the tax benefit for health insurance premium under 80D?','80d,tax,premium','health'],
 ['What is worldwide cover in health insurance?','worldwide,abroad,global','health'],
 ['What is second medical opinion benefit?','second opinion,insurer,doctor','health'],
 ['What is air ambulance coverage?','ambulance,air,emergency','health'],
 ['Can portability be denied by a new health insurer?','underwriting,deny,portability','health'],
 ['What is lifelong renewability in health insurance?','lifelong,renewable,age','health'],
 ['What is a hospital daily cash benefit?','daily cash,per day,hospital','health'],
 ['What is the role of the proposal form in health underwriting?','proposal,disclosure,honest','health'],
 ['What is the accident waiting period in health policies?','accident,day one,immediate','health'],
 ['Does health insurance cover COVID-19 treatment?','covid,coronavirus,covered','health'],
].forEach(([q,k,c]) => add(q,k,c));

// LIFE (45)
[
 ['What is term life insurance?','term,pure protection,cover','life'],
 ['What is the ideal life cover as a multiple of annual income?','10,15,income','life'],
 ['What is a ULIP?','ulip,market,fund','life'],
 ['What is the lock-in period for ULIPs?','5 years,lock','life'],
 ['What is an endowment policy?','endowment,savings,maturity','life'],
 ['What is a money-back policy?','money back,periodic,payment','life'],
 ['What is a whole life insurance policy?','whole life,99,100','life'],
 ['What is an annuity plan?','annuity,pension,income','life'],
 ['What is the difference between immediate and deferred annuity?','immediate,deferred,start','life'],
 ['What is a rider in life insurance?','rider,additional,cover','life'],
 ['What is waiver of premium rider?','waiver,premium,disability','life'],
 ['What is accidental death benefit rider?','accidental,death,extra','life'],
 ['What is critical illness rider in life insurance?','critical,illness,diagnosed','life'],
 ['What is the grace period for life insurance premium?','grace,15,30','life'],
 ['What is policy lapse in life insurance?','lapse,premium,stop','life'],
 ['What is revival of a lapsed life policy?','revival,lapsed,documents','life'],
 ['What is paid-up value in life insurance?','paid-up,reduced,sum assured','life'],
 ['What is surrender value in life insurance?','surrender,cancel,value','life'],
 ['What is a death claim in life insurance?','death,nominee,claim','life'],
 ['What documents are required for a life death claim?','death certificate,claim form','life'],
 ['What is the IRDAI timeline to settle a death claim?','30 days,settle','life'],
 ['What is an early claim investigation?','early,3 years,investigation','life'],
 ['What is maturity claim in life insurance?','maturity,discharge,policy','life'],
 ['What is nomination in life insurance under Section 39?','nomination,section 39','life'],
 ['What is assignment of a life policy?','assignment,transfer,rights','life'],
 ['What is a life insurance proposal form?','proposal,disclosure,honesty','life'],
 ['What is non-disclosure in life insurance?','non-disclosure,reject,material','life'],
 ['What is the free-look period for life insurance?','15,free look','life'],
 ['What is the tax benefit on life insurance premium under 80C?','80c,1.5 lakh,tax','life'],
 ['What is tax exemption on life maturity under 10(10D)?','10(10d),maturity,tax','life'],
 ['What is GST on life insurance premium?','gst,18,premium','life'],
 ['What is sum assured in life insurance?','sum assured,pay,death','life'],
 ['What is premium paying term?','ppt,premium,term','life'],
 ['What is a single premium life policy?','single premium,once','life'],
 ['What is a joint life policy?','joint,spouse,cover','life'],
 ['What is a child education plan in life insurance?','child,education,maturity','life'],
 ['What is a guaranteed addition in life insurance?','guaranteed,addition,sum','life'],
 ['What is a bonus in participating life policies?','bonus,declared,not guaranteed','life'],
 ['What is a life insurance settlement option?','settlement,instalments,option','life'],
 ['What is underwriting in life insurance?','underwriting,risk,medical','life'],
 ['What medical tests are common in life underwriting?','medical,blood,test','life'],
 ['What is tele-medical underwriting?','tele,video,medical','life'],
 ['What is a group life insurance policy?','group,employer,cover','life'],
 ['What is the MWP Act in life insurance?','mwp,wife,children,trust','life'],
 ['What is the difference between term and whole life insurance?','term,whole,difference','life'],
].forEach(([q,k,c]) => add(q,k,c));

// MOTOR (40)
[
 ['What is third party motor insurance?','third party,tp,mandatory','motor'],
 ['What is comprehensive motor insurance?','comprehensive,own damage,tp','motor'],
 ['What is IDV in motor insurance?','idv,insured declared value','motor'],
 ['How is IDV calculated?','market value,depreciation,idv','motor'],
 ['What is zero depreciation cover?','zero dep,full parts','motor'],
 ['Which vehicles can buy zero depreciation cover?','5 years,age,new','motor'],
 ['What is engine protect add-on?','engine,protect,hydrostatic','motor'],
 ['What is return to invoice cover?','rti,invoice,on-road','motor'],
 ['What is roadside assistance cover?','roadside,towing,assistance','motor'],
 ['What is consumables cover in motor insurance?','consumables,screws,lubricants','motor'],
 ['What is NCB in motor insurance?','ncb,no claim,bonus','motor'],
 ['What is the maximum NCB percentage?','50,ncb,maximum','motor'],
 ['Does NCB transfer when switching insurers?','ncb,transfer,switch','motor'],
 ['What is NCB protect add-on?','ncb,protect,claim','motor'],
 ['What is the motor insurance grace period?','grace,30,tp','motor'],
 ['What happens if motor TP policy lapses?','lapse,tp,renew,fresh','motor'],
 ['What documents are needed for a motor claim?','rc,licence,claim form,fir','motor'],
 ['When should an accident be reported to the motor insurer?','48 hours,intimate,prompt','motor'],
 ['When is an FIR required in a motor claim?','fir,injury,third party,theft','motor'],
 ['What is cashless motor claim at network garage?','network,garage,cashless,surveyor','motor'],
 ['What is reimbursement motor claim?','reimbursement,pay,garage,bills','motor'],
 ['How is a total loss settled in motor insurance?','idv,total loss,theft','motor'],
 ['What is theft claim process in motor insurance?','theft,untraceable,report','motor'],
 ['What is own damage premium based on?','idv,cubic,age,location','motor'],
 ['What is the third party property damage limit?','7.5 lakh,property,third','motor'],
 ['Is third party cover mandatory in India?','mandatory,law,motor vehicle act','motor'],
 ['What is compulsory personal accident cover for owner-driver?','personal accident,owner,driver','motor'],
 ['What is a motor endorsement?','endorsement,change,address','motor'],
 ['What is transfer of motor insurance on vehicle sale?','transfer,sell,vehicle,ncb','motor'],
 ['When is TP-only cover sensible for old vehicles?','tp only,old,vehicle,value','motor'],
 ['What is GST rate on motor insurance premium?','gst,18,motor','motor'],
 ['What is a surveyor in motor claims?','surveyor,inspect,assess','motor'],
 ['What is depreciation on plastic parts in motor claims?','depreciation,plastic,50','motor'],
 ['What is the validity of motor third party insurance?','1 year,validity,tp','motor'],
 ['What is long-term motor insurance package?','long term,3 year,5 year','motor'],
 ['What is break-in insurance in motor?','break-in,inspection,lapse','motor'],
 ['Is CNG addition covered in motor insurance?','cng,endorsement,fuel kit','motor'],
 ['What is the impact of an invalid driving licence on a motor claim?','licence,valid,reject','motor'],
 ['What is NCB transfer in motor insurance portability?','ncb,transfer,renewal,switch','motor'],
 ['What is a motor claim discharge voucher?','discharge,voucher,sign','motor'],
].forEach(([q,k,c]) => add(q,k,c));

// GENERAL (35)
[
 ['What is fire insurance?','fire,property,damage','general'],
 ['What is a standard fire and special perils policy?','sfsp,fire,perils','general'],
 ['What is stock insurance for businesses?','stock,business,inventory','general'],
 ['What is burglary insurance?','burglary,theft,force','general'],
 ['What is travel insurance coverage?','travel,trip,medical,abroad','general'],
 ['What does trip cancellation cover in travel insurance?','trip,cancellation,non-refundable','general'],
 ['What is loss of passport cover in travel insurance?','passport,loss,travel','general'],
 ['What is marine cargo insurance?','marine,cargo,transit','general'],
 ['How do incoterms affect marine insurance responsibility?','marine,seller,buyer,terms','general'],
 ['What is workmen compensation insurance?','workmen,employee,injury','general'],
 ['What is public liability insurance?','public liability,third party,injury','general'],
 ['What is product liability insurance?','product,liability,defect','general'],
 ['What is professional indemnity insurance?','professional,negligence,indemnity','general'],
 ['What is cyber insurance?','cyber,breach,data','general'],
 ['What is shop insurance?','shop,business,package','general'],
 ['What is fidelity guarantee insurance?','fidelity,employee,fraud','general'],
 ['What is money insurance policy?','money,transit,cash','general'],
 ['What is plate glass insurance?','glass,breakage,plate','general'],
 ['What is machinery breakdown insurance?','machinery,breakdown,mechanical','general'],
 ['What is contractors all risk insurance?','car,contractor,construction','general'],
 ['What is erection all risk insurance?','ear,erection,install','general'],
 ['What is a package policy for business?','package,combined,business','general'],
 ['What is the sum insured basis in fire insurance?','reinstatement,market value,sum','general'],
 ['What is underinsurance in fire insurance?','underinsurance,average,clause','general'],
 ['What is a policy excess in general insurance?','excess,deductible,pay','general'],
 ['What is GST on general insurance premium?','gst,18,general','general'],
 ['What is the claim intimation timeline in general insurance?','intimate,prompt,48','general'],
 ['What is a co-insurance clause in fire insurance?','co-insurance,fire,share','general'],
 ['Is terrorism cover included in fire insurance?','terrorism,add-on,fire','general'],
 ['Is earthquake cover included in a fire policy?','earthquake,add-on,peril','general'],
 ['Is flood damage covered in fire insurance?','flood,peril,covered','general'],
 ['What is business interruption insurance?','interruption,loss,profit','general'],
 ['What is a consequential loss policy?','consequential,loss,profit','general'],
 ['What is group personal accident insurance?','group,accident,cover','general'],
 ['What is standalone critical illness cover?','critical,illness,standalone','general'],
].forEach(([q,k,c]) => add(q,k,c));

// CLAIMS & REGULATORY (30)
[
 ['What is the IRDAI grievance escalation path?','bima bharosa,ombudsman,irdai','claims'],
 ['Can an agent guarantee claim approval?','never,no,guarantee','claims'],
 ['What is claim repudiation?','repudiation,reject,reason','claims'],
 ['What is claim investigation?','investigation,fraud,verify','claims'],
 ['What is subrogation in insurance claims?','subrogation,recover,third party','claims'],
 ['What is the contribution clause in insurance?','contribution,multiple,policies','claims'],
 ['What is first loss basis in claims?','first loss,partial,insurance','claims'],
 ['What is the average clause in fire claims?','average,underinsurance,reduce','claims'],
 ['What is excess in claim settlement?','excess,deductible,deducted','claims'],
 ['What is a survey report in claims?','surveyor,report,assess','claims'],
 ['What is the insurance ombudsman award limit?','ombudsman,50 lakh','claims'],
 ['What is mis-selling under IRDAI rules?','mis-selling,mislead,suitability','claims'],
 ['How is free-look cancellation refund calculated?','refund,proportional,free look','claims'],
 ['What is the death claim settlement ratio?','csr,settle,claim settlement ratio','claims'],
 ['What are claim form Part A and Part B?','part a,part b,claim form','claims'],
 ['What is an NEFT mandate in claim settlement?','neft,bank,mandate','claims'],
 ['Why are duplicate claims rejected?','duplicate,claim,reject','claims'],
 ['How does pre-existing disease non-disclosure impact claims?','non-disclosure,reject,ped','claims'],
 ['What is an ex-gratia payment?','ex gratia,goodwill','claims'],
 ['What is the limitation period for insurance claims?','limitation,years,court','claims'],
 ['What is the role of the policy document in claims?','wording,terms,policy','claims'],
 ['Who pays the survey fee in insurance claims?','survey,fee,insurer','claims'],
 ['What is a claim discharge voucher?','discharge,voucher,sign','claims'],
 ['What is the claim rejection appeal process?','appeal,grievance,escalate','claims'],
 ['What is the insurer grievance response timeline?','15 days,grievance','claims'],
 ['What is the role of the insurance ombudsman?','ombudsman,complaint,free','claims'],
 ['What is the Bima Bharosa portal?','bima bharosa,complaint,irdai','claims'],
 ['What are the consequences of insurance claim fraud?','fraud,reject,legal','claims'],
 ['Why is honest disclosure at proposal stage important?','disclosure,honest,reject','claims'],
 ['What is a claim intimation letter?','intimation,letter,claim','claims'],
].forEach(([q,k,c]) => add(q,k,c));

// CRM / AGENT OPERATIONS (25)
[
 ['What does PAYOUT mean in the Varni CRM?','commission,payout','crm'],
 ['What does CODE DETAILS mean in the Varni CRM?','responsible,agent,code','crm'],
 ['What does HASTAK mean in the Varni CRM?','referring,agent,hastak','crm'],
 ['What does blank HASTAK mean?','our office,blank,hastak','crm'],
 ['What does TP mean in the Varni CRM?','third party,tp','crm'],
 ['What is the difference between Renewal Due Date and Expiry Date?','renewal,due,different,expiry','crm'],
 ['Can one customer have multiple policies?','multiple,policies,customer,yes','crm'],
 ['What is the IRDAI commission ceiling for general insurance?','ceiling,commission,irdai','crm'],
 ['When is commission clawback applied?','clawback,lapse,cancel','crm'],
 ['What is TDS on insurance commission?','tds,commission,deduct','crm'],
 ['What is the agent licence requirement under IRDAI?','licence,irdai,agency','crm'],
 ['What is continuing education for insurance agents?','ce,points,training','crm'],
 ['What is the insurance agent code of conduct?','conduct,ethics,irdai','crm'],
 ['What is the premium collection rule for agents?','cash,receipt,proper','crm'],
 ['What is an endorsement request in agent workflow?','endorsement,change,request','crm'],
 ['What is the policy issuance process an agent follows?','proposal,premium,issue','crm'],
 ['What is a renewal reminder workflow?','renewal,reminder,follow','crm'],
 ['What is the customer needs analysis first step?','age,income,dependents','crm'],
 ['What is suitability in insurance selling?','suitability,need,first','crm'],
 ['Can commission influence product recommendation?','never,commission,objective','crm'],
 ['What is the insurance proposal form used for?','proposal,underwriting,disclosure','crm'],
 ['What is the agent role in claim intimation?','intimate,claim,insurer,help','crm'],
 ['What is the process to update customer address on a policy?','endorsement,address,insurer','crm'],
 ['What is the grace period collection process?','grace,renewal,pay','crm'],
 ['What is the process for nominating a beneficiary?','nomination,update,form','crm'],
].forEach(([q,k,c]) => add(q,k,c));

// Dedupe questions
const seen = new Set();
const rows = [];
for (const [q, kw, cat] of Q) {
  if (seen.has(q)) continue;
  seen.add(q);
  rows.push([q, [...new Set(kw.filter(Boolean))], cat]);
}

const lines = rows.map(([q, kw, cat]) =>
  `  ('${esc(q)}', ARRAY[${kw.map((k) => `'${esc(k)}'`).join(', ')}], '${cat}')`
);

const sql = `/*
# Seed 200+ real-world AI test questions

1. Plain-English summary
   Populates the shared test-question bank used by the Knowledge Base accuracy
   analytics: ${rows.length} questions across Health, Life, Motor, General,
   Claims/Regulatory and CRM/Agent-operations. Each question stores expected
   keywords the AI answer must contain to pass.

2. Data
   - Inserts into kb_test_questions with agent_id NULL (shared bank rows).
   - Idempotent: skips questions that already exist (matched by question text).

3. Security
   - No changes; RLS unchanged.
*/

INSERT INTO kb_test_questions (agent_id, question, expected_keywords, category)
SELECT NULL, q.question, q.keywords, q.category
FROM (VALUES
${lines.join(',\n')}
) AS q(question, keywords, category)
WHERE NOT EXISTS (
  SELECT 1 FROM kb_test_questions t WHERE t.question = q.question
);
`;

writeFileSync('/tmp/seed_final.sql', sql);
console.log('questions:', rows.length);
