import { repo } from './db'

// Re-running seed must neither duplicate the board nor rotate its credentials.
const project = repo.listProjects().find((p) => p.name === 'Demo') ?? repo.createProject('Demo')
console.log(`seed: project "Demo" (id=${project.id})`)
