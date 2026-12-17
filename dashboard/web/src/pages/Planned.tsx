import { Construction } from 'lucide-react';
import { Card, CardBody } from '../components/ui/primitives';
import type { NavItem } from '../nav';

/** Honest placeholder for a module that a later phase builds: says so, and shows no numbers. */
export function PlannedPage({ item }: { item: NavItem }) {
  return (
    <div className="mx-auto max-w-3xl p-6">
      <Card>
        <CardBody className="pt-5">
          <div className="flex items-start gap-3">
            <Construction className="mt-0.5 h-5 w-5 shrink-0 text-warning-ink" aria-hidden />
            <div>
              <h2 className="font-semibold">Not built yet: arrives in phase {item.phase}</h2>
              <p className="mt-1 text-sm text-ink-2">
                This module has no data source yet, so it shows nothing rather than invented numbers. What it will do:
              </p>
              <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-ink">
                {item.plan?.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
