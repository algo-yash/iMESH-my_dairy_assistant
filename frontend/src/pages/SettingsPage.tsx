import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Download, LogOut, ShieldAlert } from 'lucide-react'
import { Header } from '@/components/layout/Header'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { useToast } from '@/components/ui/Toast'
import { useAuth, storeTokens } from '@/context/AuthContext'
import { api, ApiError, download } from '@/lib/api'
import { todayIso } from '@/lib/utils'
import type { TokenPair } from '@/types'

export function SettingsPage() {
  const { user, logout, logoutEverywhere, refreshUser } = useAuth()
  const navigate = useNavigate()
  const { toast } = useToast()
  const [deleteOpen, setDeleteOpen] = useState(false)

  const exportBackup = async () => {
    try {
      await download('/settings/export', `monarch-backup-${todayIso()}.json`)
      toast('success', 'Backup downloaded')
    } catch (e: unknown) {
      toast('error', e instanceof ApiError ? e.message : 'Could not export your data')
    }
  }

  const endEverywhere = async () => {
    await logoutEverywhere()
    navigate('/login', { replace: true })
  }

  return (
    <>
      <Header title="Settings" />
      <div className="mx-auto max-w-3xl space-y-5 p-4 md:p-6">
        {user?.preferences?.is_demo === true && (
          <p className="rounded-lg border border-warning/30 bg-warning/10 px-4 py-3 text-xs text-warning">
            This is the sample account. Its data is fake and can be reset from the command line with <code>reset-demo</code>.
          </p>
        )}

        <Card>
          <CardHeader><CardTitle className="text-text-primary">Profile</CardTitle></CardHeader>
          <ProfileForm name={user?.name ?? ''} email={user?.email ?? ''} onSaved={refreshUser} />
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-text-primary">Change password</CardTitle></CardHeader>
          <PasswordForm />
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-text-primary">Your data</CardTitle></CardHeader>
          <p className="mb-4 text-sm text-text-secondary">
            Download everything MONARCH holds for you as JSON: accounts, transactions, budgets, investments, goals and subscriptions. The password is never included.
          </p>
          <Button variant="secondary" onClick={exportBackup}><Download size={15} /> Download backup</Button>
          <p className="mt-3 text-xs text-text-muted">
            The app can't restore a JSON file yet. For a full, restorable copy use <code>pg_dump</code> as described in the backup guide.
          </p>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-text-primary">Sessions</CardTitle></CardHeader>
          <p className="mb-4 text-sm text-text-secondary">Sign out here and on every other device. Any copy of an old session stops working straight away.</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => { logout().then(() => navigate('/login', { replace: true })) }}><LogOut size={15} /> Sign out</Button>
            <Button variant="secondary" onClick={endEverywhere}>Sign out everywhere</Button>
          </div>
        </Card>

        <Card className="border-danger/30">
          <CardHeader><CardTitle className="text-danger">Delete account</CardTitle></CardHeader>
          <p className="mb-4 text-sm text-text-secondary">
            Permanently deletes your account and every record in it. This cannot be undone. Export a backup first if you might want the data later.
          </p>
          <Button variant="danger" onClick={() => setDeleteOpen(true)}><ShieldAlert size={15} /> Delete my account</Button>
        </Card>
      </div>

      <DeleteAccountModal open={deleteOpen} onClose={() => setDeleteOpen(false)} onDeleted={async () => { await logout(); navigate('/login', { replace: true }) }} />
    </>
  )
}

const profileSchema = z.object({ name: z.string().trim().min(1, 'Enter your name').max(120) })

function ProfileForm({ name, email, onSaved }: { name: string; email: string; onSaved: () => Promise<void> }) {
  const { toast } = useToast()
  const form = useForm<{ name: string }>({ resolver: zodResolver(profileSchema), values: { name } })
  const save = useMutation({
    mutationFn: (v: { name: string }) => api.patch('/auth/me', { name: v.name }),
    onSuccess: async () => { await onSaved(); toast('success', 'Profile saved') },
    onError: (e: unknown) => toast('error', e instanceof ApiError ? e.message : 'Could not save your profile'),
  })
  return (
    <form noValidate onSubmit={form.handleSubmit((v) => save.mutate(v))} className="space-y-4">
      <Input label="Name" {...form.register('name')} error={form.formState.errors.name?.message} />
      <Input label="Email" value={email} disabled readOnly />
      <div className="flex justify-end"><Button type="submit" loading={save.isPending} disabled={!form.formState.isDirty}>Save profile</Button></div>
    </form>
  )
}

const passwordSchema = z
  .object({
    old_password: z.string().min(1, 'Enter your current password'),
    new_password: z.string().min(8, 'Use at least 8 characters').max(128),
    confirm: z.string(),
  })
  .refine((v) => v.new_password === v.confirm, { path: ['confirm'], message: 'The passwords do not match' })
type PasswordValues = z.infer<typeof passwordSchema>

function PasswordForm() {
  const { toast } = useToast()
  const form = useForm<PasswordValues>({ resolver: zodResolver(passwordSchema), defaultValues: { old_password: '', new_password: '', confirm: '' } })
  const change = useMutation({
    mutationFn: (v: PasswordValues) => api.post<TokenPair>('/auth/change-password', { old_password: v.old_password, new_password: v.new_password }),
    onSuccess: (tokens) => {
      storeTokens(tokens)
      form.reset()
      toast('success', 'Password changed. Other devices have been signed out.')
    },
    onError: (e: unknown) => toast('error', e instanceof ApiError ? e.message : 'Could not change the password'),
  })
  const errors = form.formState.errors
  return (
    <form noValidate onSubmit={form.handleSubmit((v) => change.mutate(v))} className="space-y-4">
      <Input label="Current password" type="password" autoComplete="current-password" {...form.register('old_password')} error={errors.old_password?.message} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="New password" type="password" autoComplete="new-password" {...form.register('new_password')} error={errors.new_password?.message} />
        <Input label="Confirm new password" type="password" autoComplete="new-password" {...form.register('confirm')} error={errors.confirm?.message} />
      </div>
      <div className="flex justify-end"><Button type="submit" loading={change.isPending}>Change password</Button></div>
    </form>
  )
}

function DeleteAccountModal({ open, onClose, onDeleted }: { open: boolean; onClose: () => void; onDeleted: () => Promise<void> }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const remove = useMutation({
    mutationFn: () => api.post('/settings/account-delete', { password }),
    onSuccess: async () => { setPassword(''); await onDeleted() },
    onError: (e: unknown) => setError(e instanceof ApiError ? e.message : 'Could not delete the account'),
  })
  const submit = () => {
    if (!password) return setError('Enter your password to confirm')
    setError(null)
    remove.mutate()
  }
  return (
    <Modal open={open} onClose={onClose} title="Delete your account?" size="sm">
      <div className="space-y-4">
        <p className="text-sm text-text-secondary">All accounts, transactions, budgets, investments, goals and subscriptions are erased. Enter your password to confirm.</p>
        <Input label="Password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} error={error ?? undefined} />
        <div className="flex justify-end gap-3">
          <Button variant="ghost" onClick={onClose}>Keep my account</Button>
          <Button variant="danger" loading={remove.isPending} onClick={submit}>Delete everything</Button>
        </div>
      </div>
    </Modal>
  )
}
