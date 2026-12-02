import { biasSide, type Bias } from '@shared';

export function BiasChip({ bias }: { bias: Bias | null }) {
  if (!bias) return null;
  const side = biasSide(bias);
  const cls = side < 0 ? 'left' : side > 0 ? 'right' : 'center';
  return (
    <span className={`chip ${cls}`} title={`Outlet bias rating: ${bias}`}>
      {bias}
    </span>
  );
}
