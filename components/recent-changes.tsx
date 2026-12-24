"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Button,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
} from "@heroui/react";
import { Undo2 } from "lucide-react";
import { describeAction, describeUndoError } from "@/lib/recent-changes";
import type { RecentAction } from "@/types/database";
import { createClient } from "@/utils/supabase/client";

const TIME_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/** A button that lists recent changes, each of which can be undone. */
export default function RecentChanges({
  onChanged,
}: {
  /** Called after an undo or redo, for pages that load their own data. */
  onChanged?: () => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [actions, setActions] = useState<RecentAction[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");

  const load = async () => {
    const { data, error: loadError } =
      await createClient().rpc("recent_actions");
    if (loadError) setError(describeUndoError(loadError.code));
    else setActions(data);
  };

  const handleOpen = () => {
    setOpen(true);
    setActions(null);
    setError(null);
    setStatus("");
    void load();
  };

  const run = async (action: RecentAction) => {
    if (busyId) return;
    setBusyId(action.action_id);
    setError(null);
    setStatus("");
    const { error: undoError } = await createClient().rpc("undo_action", {
      target: action.action_id,
      redo: action.undone,
    });
    if (undoError) setError(describeUndoError(undoError.code));
    else {
      const { title } = describeAction(action);
      setStatus(`${action.undone ? "Redone" : "Undone"}: ${title}.`);
      onChanged?.();
      router.refresh();
    }
    await load();
    setBusyId(null);
  };

  return (
    <>
      <Button
        variant="flat"
        startContent={<Undo2 aria-hidden="true" size={18} />}
        onPress={handleOpen}
      >
        Undo
      </Button>
      <Modal
        isOpen={open}
        onOpenChange={setOpen}
        size="xl"
        scrollBehavior="inside"
      >
        <ModalContent>
          <ModalHeader className="flex flex-col gap-1">
            Recent changes
            <span className="text-sm font-normal text-default-500">
              Undoing an import removes only the entries it added.
            </span>
          </ModalHeader>
          <ModalBody>
            {error && (
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            )}
            <p role="status" className="sr-only">
              {status}
            </p>
            {!actions ? (
              !error && <p className="py-6 text-center">Loading…</p>
            ) : actions.length === 0 ? (
              <p className="py-6 text-center text-default-500">
                No changes in the last 30 days.
              </p>
            ) : (
              <ul className="flex flex-col divide-y divide-default-200">
                {actions.map((action) => {
                  const { title, detail } = describeAction(action);
                  const verb = action.undone ? "Redo" : "Undo";
                  return (
                    <li
                      key={action.action_id}
                      className="flex items-center gap-3 py-3"
                    >
                      <div
                        className={`min-w-0 flex-1 ${action.undone ? "text-default-500" : ""}`}
                      >
                        <p className="font-medium">
                          <span className={action.undone ? "line-through" : ""}>
                            {title}
                          </span>
                          {action.undone && " (undone)"}
                        </p>
                        <p className="break-words text-sm text-default-500">
                          {detail}
                        </p>
                        <p className="text-xs text-default-500">
                          {TIME_FORMATTER.format(new Date(action.created_at))}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant={action.undone ? "light" : "flat"}
                        color={action.undone ? "default" : "primary"}
                        aria-label={`${verb}: ${title}. ${detail}`}
                        isLoading={busyId === action.action_id}
                        isDisabled={busyId !== null}
                        onPress={() => run(action)}
                      >
                        {verb}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </ModalBody>
          <ModalFooter>
            <Button variant="light" onPress={() => setOpen(false)}>
              Close
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </>
  );
}
