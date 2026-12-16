import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProjectDto } from '@tt/shared';
import { QuickAdd } from '@/components/tasks';
import { ToastProvider } from '@/components/toast';

const projects: ProjectDto[] = [
  { id: 1, name: 'kantor', color: '#3b82f6', archivedAt: null, taskCount: 0, doneCount: 0 },
];

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <QuickAdd tz="Asia/Jakarta" projects={projects} />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return screen.getByLabelText('Tambah task cepat');
}

afterEach(() => vi.unstubAllGlobals());

describe('QuickAdd', () => {
  it('previews what the parser understood before saving', () => {
    const input = setup();
    fireEvent.change(input, { target: { value: 'kirim laporan besok jam 3 #kantor !penting' } });
    expect(screen.getByText('kirim laporan')).toBeInTheDocument();
    expect(screen.getByText(/Besok · 15:00/)).toBeInTheDocument();
    expect(screen.getByText('#kantor')).toBeInTheDocument();
    expect(screen.getByText(/Prioritas tinggi/i)).toBeInTheDocument();
  });

  it('marks a project that does not exist yet as new', () => {
    const input = setup();
    fireEvent.change(input, { target: { value: 'beli kopi #dapur' } });
    expect(screen.getByText('#dapur (baru)')).toBeInTheDocument();
  });

  it('sends the raw text to /tasks/quick and clears the field', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ task: { id: 42 }, projectCreated: true }), { status: 201, headers: { 'content-type': 'application/json' } }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const input = setup();
    fireEvent.change(input, { target: { value: 'beli kopi #dapur' } });
    fireEvent.submit(input.closest('form')!);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/v1/tasks/quick');
    expect(JSON.parse(init.body as string)).toEqual({ text: 'beli kopi #dapur' });
    await waitFor(() => expect(input).toHaveValue(''));
    expect(await screen.findByText(/#42 dicatat \(project baru dibuat\)/)).toBeInTheDocument();
  });
});
