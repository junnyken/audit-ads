// [ĐỀ XUẤT — chờ duyệt]: wording tracked in docs/PENDING_INVITES_AND_GROUP_URL_UX.md.
export function PendingInviteObservation({ count }: { count: number | null }) {
  return <div className="text-[11px] text-muted-foreground">
    <p>Lời mời chờ (quan sát đã lưu): {count == null ? 'Chưa rõ' : count}</p>
    <p>Thời điểm quan sát: chưa rõ. Dữ liệu có thể cũ; chưa xác nhận số hiện tại.</p>
  </div>
}
