import { redirect } from 'next/navigation'
import { repo } from '@th/db'
import Shell from '@/components/shell/Shell'
import { isAuthConfigured, isAuthed } from '@/lib/auth'
import SiteManager from './SiteManager'

export const dynamic = 'force-dynamic'

export default async function Sites() {
  if (!isAuthConfigured() || !(await isAuthed())) redirect('/login')
  // Only ids and labels cross the server/client boundary. Project credentials never enter the page payload.
  const projects = repo.listProjects().map(({ id, name }) => ({ id, name }))
  return (
    <Shell active="sites">
      <div className="wrap">
        <SiteManager initial={repo.listEmbedSites()} projects={projects} />
      </div>
    </Shell>
  )
}
