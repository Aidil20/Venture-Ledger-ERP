import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Lock,
  Mail,
  Plus,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
  Users,
} from 'lucide-react';
import { useErp } from '../../context/ErpContext';
import {
  PRO_MAX_ACTIVE_MEMBERS,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  type MemberStatus,
  type TenantMember,
  canAddActiveMember,
  canModifyTargetMember,
} from '../../shared/rbac';

const STATUS_META: Record<MemberStatus, { label: string; className: string }> = {
  active: {
    label: 'Aktif',
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  invited: {
    label: 'Menunggu Login',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  disabled: {
    label: 'Dinonaktifkan',
    className: 'bg-slate-100 text-slate-600 border-slate-300',
  },
};

export const TeamManagementView: React.FC = () => {
  const {
    mode,
    user,
    tenantOwnerUid,
    isCompanyOwner,
    activeCompany,
    members,
    loadingMembers,
    ensureMembersLoaded,
    inviteMember,
    updateMemberRole,
    toggleMemberStatus,
    removeMember,
    subscription,
    openPaywall,
    notify,
  } = useErp();

  const [showInviteForm, setShowInviteForm] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'akuntan' | 'kasir'>('kasir');
  const [inviting, setInviting] = useState(false);
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

  useEffect(() => {
    if (isCompanyOwner && activeCompany) {
      void ensureMembersLoaded();
    }
  }, [isCompanyOwner, activeCompany, ensureMembersLoaded]);

  if (!isCompanyOwner) {
    return (
      <section className="bg-white border border-slate-200 rounded-lg p-8 text-center space-y-2">
        <Lock className="w-8 h-8 mx-auto text-slate-400" />
        <h2 className="text-base font-semibold text-slate-900">Akses Terbatas</h2>
        <p className="text-xs text-slate-600 max-w-md mx-auto">
          Halaman Manajemen Tim &amp; Peran hanya dapat diakses oleh Owner entitas usaha.
        </p>
      </section>
    );
  }

  const isEffectivePro =
    mode === 'demo' || (subscription.isProActive && !subscription.isTrial);
  const quota = canAddActiveMember(members, {
    isProActive: isEffectivePro,
    isTrial: mode === 'demo' ? false : subscription.isTrial,
  });

  const actorUid = mode === 'demo' ? 'demo-owner' : user?.uid ?? tenantOwnerUid;

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quota.allowed) {
      if (subscription.isTrial || !subscription.isProActive) {
        openPaywall('Undang Anggota Tim (Multi-User)');
      } else if (quota.reason) {
        notify('error', quota.reason);
      }
      return;
    }
    setInviting(true);
    try {
      await inviteMember({
        displayName: displayName.trim(),
        email: email.trim(),
        role,
      });
      setDisplayName('');
      setEmail('');
      setRole('kasir');
      setShowInviteForm(false);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal mengundang anggota tim.');
    } finally {
      setInviting(false);
    }
  };

  const handleRoleChange = async (member: TenantMember, nextRole: 'akuntan' | 'kasir') => {
    if (member.role === nextRole) return;
    setBusyMemberId(member.id);
    try {
      await updateMemberRole(member, nextRole);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal mengubah peran anggota.');
    } finally {
      setBusyMemberId(null);
    }
  };

  const handleToggleStatus = async (member: TenantMember) => {
    setBusyMemberId(member.id);
    try {
      await toggleMemberStatus(member);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal memperbarui status anggota.');
    } finally {
      setBusyMemberId(null);
    }
  };

  const handleRemove = async (member: TenantMember) => {
    setBusyMemberId(member.id);
    try {
      await removeMember(member);
      setConfirmRemoveId(null);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal menghapus anggota.');
    } finally {
      setBusyMemberId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Quota & Action Header */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 bg-slate-900 text-white flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start gap-3">
            <Users className="w-5 h-5 text-sky-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-semibold">
                Manajemen Tim &amp; Akses Peran — {activeCompany?.name}
              </h2>
              <p className="text-xs text-slate-300 mt-0.5">
                Undang staf Akuntan atau Kasir menggunakan email mereka untuk akses berbasis peran
                tanpa membagikan kredensial Owner.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              if (!quota.allowed && (subscription.isTrial || !subscription.isProActive)) {
                openPaywall('Undang Anggota Tim (Multi-User)');
                return;
              }
              setShowInviteForm((v) => !v);
            }}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold bg-sky-500 hover:bg-sky-400 text-slate-950 rounded-md whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Undang Anggota
          </button>
        </div>

        <div className="p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-slate-50/70">
          <div className="space-y-1 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-slate-900">Kuota Kursi Tim Aktif / Terundang:</span>
              <span className="font-mono font-bold text-sky-800 bg-sky-50 border border-sky-200 px-2 py-0.5 rounded">
                {quota.usedSeats} / {quota.maxSeats} kursi
              </span>
              <span className="text-slate-600">
                (
                {isEffectivePro
                  ? mode === 'demo'
                    ? `Simulasi Paket Pro · hingga ${PRO_MAX_ACTIVE_MEMBERS} anggota aktif`
                    : `Paket Pro mendukung hingga ${PRO_MAX_ACTIVE_MEMBERS} anggota aktif`
                  : 'Masa Uji Coba hanya mencakup 1 Owner'}
                )
              </span>
            </div>
            {!quota.allowed && quota.reason && (
              <p className="text-amber-800 font-medium">{quota.reason}</p>
            )}
          </div>

          {!quota.allowed && (subscription.isTrial || !subscription.isProActive) && (
            <button
              type="button"
              onClick={() => openPaywall('Buka Kuota Hingga 5 Anggota Tim')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-sky-400" />
              Upgrade Paket Pro
            </button>
          )}
        </div>
      </section>

      {/* Invite Form */}
      {showInviteForm && (
        <section className="bg-white border border-sky-200 rounded-lg overflow-hidden">
          <div className="px-6 py-3.5 bg-sky-50 border-b border-sky-200 flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-slate-900">Undang Anggota Tim Baru</h3>
            <button
              type="button"
              onClick={() => setShowInviteForm(false)}
              className="text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              Tutup
            </button>
          </div>
          <form onSubmit={handleInviteSubmit} className="p-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="team-name" className="block text-xs font-medium text-slate-700 mb-1">
                  Nama Lengkap Staf
                </label>
                <input
                  id="team-name"
                  type="text"
                  required
                  placeholder="Mis. Siti Rahayu"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label htmlFor="team-email" className="block text-xs font-medium text-slate-700 mb-1">
                  Alamat Email Login Staf
                </label>
                <input
                  id="team-email"
                  type="email"
                  required
                  placeholder="staf@perusahaan.co.id"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label htmlFor="team-role" className="block text-xs font-medium text-slate-700 mb-1">
                  Peran Akses (RBAC)
                </label>
                <select
                  id="team-role"
                  value={role}
                  onChange={(e) => setRole(e.target.value as 'akuntan' | 'kasir')}
                  className="w-full min-h-[40px] px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                >
                  <option value="kasir">Kasir (POS, Stok Keluar &amp; Piutang)</option>
                  <option value="akuntan">Akuntan (Pembukuan, Laporan SAK &amp; V-Tax)</option>
                </select>
              </div>
            </div>

            <div className="p-3 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-700 space-y-1">
              <div className="font-semibold text-slate-900">
                Hak Akses {ROLE_LABELS[role]}:
              </div>
              <p>{ROLE_DESCRIPTIONS[role]}</p>
              <p className="text-[11px] text-slate-500 pt-1">
                Setelah diundang, staf cukup masuk atau mendaftar memakai email yang sama (via
                Email/Kata Sandi atau Google) dan ruang kerja entitas ini akan terbuka otomatis.
              </p>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="submit"
                disabled={inviting || !quota.allowed}
                className="px-5 py-2.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-md"
              >
                {inviting ? 'Menyimpan Undangan...' : 'Kirim Undangan Tim'}
              </button>
              <button
                type="button"
                onClick={() => setShowInviteForm(false)}
                className="px-4 py-2.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
              >
                Batal
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Member Directory */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900">
            Daftar Anggota &amp; Undangan ({members.length})
          </h3>
          {loadingMembers && (
            <span className="text-xs text-slate-500">Memuat daftar tim...</span>
          )}
        </div>

        {members.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Belum ada anggota tim yang terdaftar selain Owner.
          </div>
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-slate-200">
              {members.map((m) => {
                const st = STATUS_META[m.status];
                const isSelfOrOwner = !canModifyTargetMember(actorUid, m, 'remove').allowed;
                const isBusy = busyMemberId === m.id;
                const isConfirming = confirmRemoveId === m.id;

                return (
                  <div key={m.id} className="p-4 space-y-3 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 truncate">
                          {m.displayName}
                        </div>
                        <div className="text-slate-600 font-mono text-[11px] truncate flex items-center gap-1 mt-0.5">
                          <Mail className="w-3 h-3 shrink-0" />
                          {m.email}
                        </div>
                      </div>
                      <span className={`px-2 py-0.5 text-[11px] font-semibold border rounded shrink-0 ${st.className}`}>
                        {st.label}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 font-medium">Peran:</span>
                      {m.role === 'owner' ? (
                        <span className="font-semibold text-slate-900">Owner Utama</span>
                      ) : (
                        <select
                          aria-label={`Ubah peran ${m.displayName}`}
                          disabled={isBusy || isSelfOrOwner}
                          value={m.role}
                          onChange={(e) =>
                            void handleRoleChange(m, e.target.value as 'akuntan' | 'kasir')
                          }
                          className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                        >
                          <option value="akuntan">Akuntan</option>
                          <option value="kasir">Kasir</option>
                        </select>
                      )}
                    </div>

                    {!isSelfOrOwner && (
                      <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleToggleStatus(m)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md disabled:opacity-50"
                        >
                          {m.status === 'disabled' ? (
                            <>
                              <UserCheck className="w-3.5 h-3.5 text-emerald-700" />
                              Aktifkan
                            </>
                          ) : (
                            <>
                              <UserX className="w-3.5 h-3.5 text-amber-700" />
                              Nonaktifkan
                            </>
                          )}
                        </button>

                        {isConfirming ? (
                          <span className="inline-flex items-center gap-1.5 bg-red-50 border border-red-200 rounded px-2 py-1">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleRemove(m)}
                              className="text-[11px] font-semibold text-red-700"
                            >
                              Ya, Hapus
                            </button>
                            <span className="text-slate-300">/</span>
                            <button
                              type="button"
                              onClick={() => setConfirmRemoveId(null)}
                              className="text-[11px] text-slate-600"
                            >
                              Batal
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmRemoveId(m.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded-md"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Hapus
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                    <th className="py-3 px-4 font-medium">Nama Anggota</th>
                    <th className="py-3 px-4 font-medium">Email</th>
                    <th className="py-3 px-4 font-medium">Peran</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium text-right">Kelola Akses</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {members.map((m) => {
                    const st = STATUS_META[m.status];
                    const isSelfOrOwner = !canModifyTargetMember(actorUid, m, 'remove').allowed;
                    const isBusy = busyMemberId === m.id;
                    const isConfirming = confirmRemoveId === m.id;

                    return (
                      <tr key={m.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4 font-medium text-slate-900">
                          {m.displayName}
                          {m.role === 'owner' && (
                            <span className="ml-2 text-[11px] font-semibold text-sky-700">
                              (Utama)
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-600">{m.email}</td>
                        <td className="py-3 px-4">
                          {m.role === 'owner' ? (
                            <span className="font-semibold text-slate-900">Owner</span>
                          ) : (
                            <select
                              aria-label={`Peran untuk ${m.email}`}
                              disabled={isBusy || isSelfOrOwner}
                              value={m.role}
                              onChange={(e) =>
                                void handleRoleChange(m, e.target.value as 'akuntan' | 'kasir')
                              }
                              className="px-2.5 py-1 text-xs border border-slate-300 rounded bg-white disabled:opacity-50"
                            >
                              <option value="akuntan">Akuntan</option>
                              <option value="kasir">Kasir</option>
                            </select>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <span className={`inline-flex px-2 py-0.5 text-[11px] font-semibold border rounded ${st.className}`}>
                            {st.label}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {isSelfOrOwner ? (
                            <span className="text-[11px] text-slate-400">Terproteksi</span>
                          ) : (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleToggleStatus(m)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded disabled:opacity-50"
                              >
                                {m.status === 'disabled' ? (
                                  <>
                                    <CheckCircle2 className="w-3 h-3 text-emerald-700" />
                                    Aktifkan
                                  </>
                                ) : (
                                  <>
                                    <UserX className="w-3 h-3 text-amber-700" />
                                    Nonaktifkan
                                  </>
                                )}
                              </button>

                              {isConfirming ? (
                                <span className="inline-flex items-center gap-1.5 bg-red-50 border border-red-200 rounded px-2 py-1">
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void handleRemove(m)}
                                    className="text-[11px] font-semibold text-red-700 hover:text-red-900"
                                  >
                                    Ya, Hapus
                                  </button>
                                  <span className="text-slate-300">/</span>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmRemoveId(null)}
                                    className="text-[11px] text-slate-600 hover:text-slate-900"
                                  >
                                    Batal
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => setConfirmRemoveId(m.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50 border border-red-200 rounded disabled:opacity-50"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  {m.status === 'invited' ? 'Batalkan' : 'Hapus'}
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* Role Capability Matrix Summary */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {(['owner', 'akuntan', 'kasir'] as const).map((r) => (
          <div key={r} className="bg-white border border-slate-200 rounded-lg p-5 space-y-2">
            <div className="text-sm font-semibold text-slate-900">{ROLE_LABELS[r]}</div>
            <p className="text-xs text-slate-600 leading-relaxed">{ROLE_DESCRIPTIONS[r]}</p>
          </div>
        ))}
      </section>
    </div>
  );
};
