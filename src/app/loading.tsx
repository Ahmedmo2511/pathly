import { Brand } from "@/shared/brand";
export default function Loading() {
  return (
    <div className="splash" role="status">
      <Brand />
      <i aria-hidden="true" />
    </div>
  );
}
