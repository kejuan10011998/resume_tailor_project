'use client';

import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { NavPageHeader } from '@/components/nav/NavPageHeader';
import FlowcvEditor from '@/app/templates/[id]/flowcv-editor';

type ResumeEditorViewProps = {
  resumeId: string | null;
};

export function ResumeEditorView({ resumeId }: ResumeEditorViewProps) {
  const router = useRouter();
  const { data: session } = useSession();
  const editorRef = useRef<{ saveAndLeave: () => Promise<void> } | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const [showLeaveModal, setShowLeaveModal] = useState(false);

  function handleBackClick() {
    if (!isDirty) {
      router.push('/resumes');
      return;
    }
    setShowLeaveModal(true);
  }

  async function handleLeaveChoice(shouldSave: boolean) {
    setShowLeaveModal(false);
    if (shouldSave && editorRef.current) {
      await editorRef.current.saveAndLeave();
    } else {
      router.push('/resumes');
    }
  }

  const userName = session?.user?.name ?? session?.user?.email ?? null;

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="mx-auto max-w-[1600px] px-6 py-6">
        <NavPageHeader
          title={resumeId === null ? 'New resume' : 'Resume editor'}
          userName={userName}
          backHref="/resumes"
          backLabel="Resumes"
          onBackClick={handleBackClick}
        />
      </div>

      <FlowcvEditor
        resumeId={resumeId}
        ref={editorRef}
        onDirtyChange={setIsDirty}
      />

      {showLeaveModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <h2 className="text-lg font-semibold text-slate-900">Save resume?</h2>
            <p className="mt-1 text-sm text-slate-500">
              Your changes have not been saved. Do you want to save this resume before leaving?
            </p>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowLeaveModal(false)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleLeaveChoice(false)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                No, discard
              </button>
              <button
                type="button"
                onClick={() => handleLeaveChoice(true)}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
              >
                Yes, save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
