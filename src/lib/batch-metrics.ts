// Shared display labels for batch details and their loading state.
export const MANUAL_CARDS=[
 ['all','Records in batch'],['assigned','Assignments recorded'],['open','Still open'],
 ['done','Done · checks passed'],['quality','Marked done · needs correction'],
 ['available','Available · WH ID recorded'],['onboarded','Added to DB · WH ID recorded'],
 ['connected','With a logged connected call'],['retry_due','Follow-up due or unscheduled'],['dropped','Unassigned / reassigned'],
] as const;
export const MANUAL_METRIC_DESCRIPTIONS:Record<string,string>={
 all:'Every record in the original batch selection, including records skipped during assignment.',
 assigned:'Batch records linked to an assignment, including assignments later completed, unassigned or reassigned.',
 open:'Assignments that are still open with their original caller.',
 done:'Marked done and passes the saved result, warehouse ID and closure checks. Historical assignments can pass without a logged call.',
 quality:'Marked done, but a saved result, warehouse ID, closure explanation or follow-up status needs correction. Each row shows the first rule that failed.',
 available:'The saved manual result is Available and a warehouse reference is recorded. The assignment may still be open.',
 onboarded:'Staff marked Added to DB and recorded a warehouse reference. This does not confirm that the record exists in the external warehouse database.',
 connected:'Assignments with at least one logged Connected, Call back later, Will check and get back, Leased out or No property for rent attempt. Unlogged calls are not counted.',
 retry_due:'Open assignments that need another call and have a follow-up time that is due or has not been set.',
 dropped:'The original assignment was unassigned or replaced during reassignment. The current owner is shown in the table.',
};
export const AI_CARDS=[['all','Targeted contacts'],['attempted','Contacts attempted'],['connected','Contacts with a conversation'],['available','Latest Available'],['unavailable','Latest Unavailable'],['unclear','Latest Unclear'],['pending','No final result'],['failure','Operational failures'],['blocked','Balance blocked']] as const;
