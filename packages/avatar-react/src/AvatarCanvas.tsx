import type { HTMLAttributes, PropsWithChildren } from "react";

export type AvatarCanvasProps = PropsWithChildren<HTMLAttributes<HTMLDivElement>>;

export function AvatarCanvas({ children, ...props }: AvatarCanvasProps) {
  return <div {...props}>{children}</div>;
}
