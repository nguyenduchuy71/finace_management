import { useRef } from 'react'
import { Search, X } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'

/**
 * Ô tìm thẻ của tab "Mục tiêu". State nằm ở TargetChecklist (cục bộ, không vào filterStore/URL);
 * không dùng components/filters/SearchInput vì nó ghi thẳng filterStore và có debounce.
 */
export function TargetChecklistSearch({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const inputRef = useRef<HTMLInputElement>(null)
  return (
    <div className="relative">
      <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        ref={inputRef}
        type="search" aria-label="Tìm thẻ"
        placeholder="Tìm theo tên thẻ, ngân hàng, 4 số cuối"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-[44px] pl-8 pr-8 [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <Button
          variant="ghost" size="icon" aria-label="Xoá nội dung ô tìm"
          className="absolute right-1 top-1/2 h-7 w-7 -translate-y-1/2"
          onClick={() => {
            onChange('')
            // Nút tự gỡ khi ô trống: đưa focus về ô tìm, không rơi xuống <body>.
            inputRef.current?.focus()
          }}
        >
          <X className="h-3 w-3" />
        </Button>
      )}
    </div>
  )
}
