// Adapted from shadcn/ui's MIT-licensed Button (see THIRD_PARTY_NOTICES.md).
import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva("inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-xs font-medium disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime-300", {
  variants: {
    variant: {
      default: "bg-primary text-primary-foreground hover:bg-lime-200",
      outline: "border border-border bg-transparent text-foreground hover:bg-accent",
      ghost: "text-muted-foreground hover:bg-accent hover:text-foreground",
    },
    size: { default: "h-9 px-3", sm: "h-8 px-2.5", icon: "size-8" },
  }, defaultVariants: {variant: "default", size: "default"},
});
export function Button({className, variant, size, asChild = false, ...props}:
  React.ComponentProps<"button"> & VariantProps<typeof buttonVariants> & {asChild?: boolean}) {
  const Comp = asChild ? Slot : "button";
  return <Comp data-slot="button" className={cn(buttonVariants({variant, size, className}))} {...props} />;
}
