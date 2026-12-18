// Preserve production's retained-phone fallback when a provider snapshot omits
// both number fields. A usable execution number always takes precedence.
export const CONTACT_PHONES_SQL = `
  select entity_type,entity_id,phone_last10 from bolna_assignment_contacts
  union all
  select 'call',c.id,p.phone_last10 from bolna_call_logs c
    join raw_phone_numbers p using(phone_id)
    where coalesce(c.phone_last10,'') !~ '^[0-9]{10}$'
      and p.phone_last10 ~ '^[0-9]{10}$'`;

// Same phone rules as CONTACT_PHONES_SQL, starting from assignments. The Raw
// grid only needs numbers linked to listings. Keep their unique phone IDs so
// ownership and warehouse exclusions can share one join to raw_phones.
export function assignedListingPhoneIds(state: "never" | "unassigned") {
  const states = state === "never" ? "true" : "a.state in ('open','done')";
  return {
    // An assignment still owns its listing if no usable phone remains.
    direct: `not exists (select 1 from bolna_assignments a
      where a.entity_type='record' and ${states} and a.entity_id=r.id)`,
    phones: `select rp.phone_id from bolna_assignments a
      join raw_phones rp on rp.master_id=a.entity_id
      join raw_phone_numbers p using(phone_id)
      where a.entity_type='record' and ${states} and p.phone_last10 ~ '^[0-9]{10}$'
    union all
    select p.phone_id from bolna_assignments a
      join bolna_call_logs c on c.id=a.entity_id
      join raw_phone_numbers p on p.phone_last10=c.phone_last10
      where a.entity_type='call' and ${states} and c.phone_last10 ~ '^[0-9]{10}$'
    union all
    select p.phone_id from bolna_assignments a
      join bolna_call_logs c on c.id=a.entity_id
      join raw_phone_numbers p on p.phone_id=c.phone_id
      where a.entity_type='call' and ${states} and coalesce(c.phone_last10,'') !~ '^[0-9]{10}$'
        and p.phone_last10 ~ '^[0-9]{10}$'`,
  };
}
