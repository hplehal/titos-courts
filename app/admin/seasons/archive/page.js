import SeasonsManager from '@/components/admin/SeasonsManager'

// Same manager, filtered to finished seasons — see ARCHIVED_STATUSES there.
export default function SeasonArchivePage() {
  return <SeasonsManager archive />
}
