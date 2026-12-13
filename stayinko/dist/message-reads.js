export async function recordMessageReads(client,channel,messages,userId) {
  const rows = messages.filter(message=>message.sender_id!==userId)
    .map(message=>({channel,message_id:message.id}));
  if (!rows.length) return;
  // A failed receipt must leave the displayed conversation usable.
  await client.from('member_message_reads').upsert(rows,{ignoreDuplicates:true})
    .abortSignal(AbortSignal.timeout(3000));
}
