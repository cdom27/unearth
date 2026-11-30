"use client";

import { navLinks } from "@/app/_lib/static/nav-links";
import Link from "next/link";
import { usePathname } from "next/navigation";
import BarChartIcon from "@/app/_components/icons/barchart";
import ListHeartIcon from "@/app/_components/icons/list-heart";
import MagicWandIcon from "@/app/_components/icons/magic-wand";
import GridIcon from "@/app/_components/icons/grid";
import UserIcon from "../icons/user";
import { authClient } from "@/app/_lib/auth/auth-client";

const iconMap: Record<
  string,
  React.ComponentType<{ className?: string; filled?: boolean }>
> = {
  Analyze: MagicWandIcon,
  Discover: GridIcon,
  Ratings: BarChartIcon,
  Topics: ListHeartIcon,
};

const mobileNavOrder: Record<string, string> = {
  Discover: "order-1",
  Ratings: "order-2",
  Analyze: "order-3",
  Topics: "order-4",
};

export default function MobileNav() {
  const pathname = usePathname();
  const { data: session } = authClient.useSession();
  const accountHref = session ? "/account" : "/login";
  const accountLabel = session ? "Account" : "Login";
  const isAccountActive = pathname === accountHref;

  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 w-full max-w-full bg-clay-900 text-clay-50 sm:hidden">
      <ul className="grid min-w-0 grid-cols-5 justify-items-center">
        {navLinks.map((link) => {
          const Icon = iconMap[link.label];
          const isActive = pathname === link.href;

          return (
            <li key={link.label} className={mobileNavOrder[link.label]}>
              <Link
                href={link.href}
                className={`flex flex-col items-center gap-1 px-2 py-3 transition-colors ${
                  isActive ? "text-clay-100" : "text-clay-50"
                }`}
              >
                {Icon && (
                  <Icon
                    className={`${link.label === "Topics" ? "size-5" : "size-4"} ${isActive ? "text-brand-500" : "text-clay-50"}`}
                    filled={isActive}
                  />
                )}
                <span className="text-xs font-medium">{link.label}</span>
              </Link>
            </li>
          );
        })}

        <li className="order-5">
          <Link
            href={accountHref}
            className={`flex flex-col items-center gap-1 px-2 py-3 transition-colors ${
              isAccountActive ? "text-clay-100" : "text-clay-50"
            }`}
          >
            <UserIcon
              className={`size-4 ${isAccountActive ? "text-brand-500" : "text-clay-50"}`}
              filled={isAccountActive}
            />
            <span className="text-xs font-medium">{accountLabel}</span>
          </Link>
        </li>
      </ul>
    </nav>
  );
}
