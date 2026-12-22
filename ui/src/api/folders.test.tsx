import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, test, vi } from 'vitest'
import { ApiProvider } from './ApiProvider'
import { ApiError } from './client'
import { createFixtureClient, type FixtureOptions } from './fixtures/fixture-client'
import { folderNames, folderNameTaken, sortFolders, withFolder } from './folders'
import { useCreateFolder, useDeleteFolder, useFolders, useMoveToFolder, useRenameFolder, useTranscripts } from './queries'
import type { TranscriptListItem } from './types'

const item = (id: number, folder_id: number | null = null) => ({ id, folder_id }) as TranscriptListItem

test('sortFolders: by name, case aside, numbers as numbers', () => {
  const names = ['Sprint 10', 'acme', 'Sprint 2', 'Банк', 'Acorn'].map((name, id) => ({ id, name }))
  expect(sortFolders(names).map(folder => folder.name)).toEqual(['acme', 'Acorn', 'Sprint 2', 'Sprint 10', 'Банк'])
})

test('folderNameTaken: whatever the case and script, but not by the folder itself', () => {
  const folders = [{ id: 1, name: 'Acme' }, { id: 2, name: 'Проект' }]
  expect(folderNameTaken(folders, ' ACME ')).toBe(true)
  expect(folderNameTaken(folders, 'проект')).toBe(true)
  expect(folderNameTaken(folders, 'ACME', 1)).toBe(false)
  expect(folderNameTaken(folders, 'Acme 2')).toBe(false)
})

test('withFolder moves only those named; folderNames leaves out those in no folder or in one unknown', () => {
  const list = [item(1), item(2, 5), { id: 3 } as TranscriptListItem, item(4, 9)]
  expect(withFolder(list, [1, 2], 7).map(row => row.folder_id)).toEqual([7, 7, undefined, 9])
  expect([...folderNames(list, [{ id: 5, name: 'Acme' }])]).toEqual([[2, 'Acme']])
})

describe('the hooks', () => {
  const setup = async (options: FixtureOptions = {}) => {
    const client = createFixtureClient({ folders: [{ id: 1, name: 'Acme', recordings: [2] }, { id: 2, name: 'Hiring' }], ...options })
    const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider client={client}>{children}</ApiProvider>
    const { result } = renderHook(() => ({
      list: useTranscripts().data, folders: useFolders().data,
      move: useMoveToFolder(), create: useCreateFolder(), rename: useRenameFolder(), remove: useDeleteFolder(),
    }), { wrapper })
    await waitFor(() => expect(result.current.list && result.current.folders).toBeTruthy())
    const folderOf = (id: number) => result.current.list!.find(row => row.id === id)!.folder_id
    const names = () => result.current.folders!.map(folder => folder.name)
    return { client, result, folderOf, names }
  }

  test('a move shows at once and is sent', async () => {
    const { client, result, folderOf } = await setup()
    const send = vi.spyOn(client, 'setTranscriptsFolder')
    act(() => result.current.move.mutate({ transcriptIds: [2, 4], folderId: 2 }))
    await waitFor(() => expect([folderOf(2), folderOf(4)]).toEqual([2, 2]))
    expect(send).toHaveBeenCalledWith([2, 4], 2)
    await waitFor(() => expect(result.current.move.isSuccess).toBe(true))
    expect((await client.listTranscripts()).filter(row => row.folder_id === 2)).toHaveLength(2)
  })

  test('a move that fails goes back', async () => {
    const { result, folderOf } = await setup({ overrides: { setTranscriptsFolder: () => Promise.reject(new ApiError(500, 'no')) } })
    act(() => result.current.move.mutate({ transcriptIds: [2], folderId: null }))
    await waitFor(() => expect(result.current.move.isError).toBe(true))
    expect(folderOf(2)).toBe(1)
  })

  test('a new folder comes with its recordings', async () => {
    const { result, folderOf, names } = await setup()
    await act(() => result.current.create.mutateAsync({ name: 'Board', transcriptIds: [4] }))
    await waitFor(() => expect(names()).toContain('Board'))
    expect(folderOf(4)).toBe(result.current.folders!.find(folder => folder.name === 'Board')!.id)
  })

  test('a taken name is refused, and a refused rename goes back', async () => {
    const { result, names } = await setup()
    await expect(act(() => result.current.create.mutateAsync({ name: 'ACME', transcriptIds: [] }))).rejects.toMatchObject({ code: 'folder_name_taken' })
    act(() => result.current.rename.mutate({ folderId: 2, name: 'acme' }))
    await waitFor(() => expect(result.current.rename.isError).toBe(true))
    expect(names()).toEqual(['Acme', 'Hiring'])
    act(() => result.current.rename.mutate({ folderId: 2, name: 'People' }))
    await waitFor(() => expect(names()).toEqual(['Acme', 'People']))
  })

  test('a deleted folder leaves its recordings in none', async () => {
    const { result, folderOf, names } = await setup()
    await act(() => result.current.remove.mutateAsync(1))
    await waitFor(() => expect(names()).toEqual(['Hiring']))
    expect(folderOf(2)).toBeNull()
  })
})
