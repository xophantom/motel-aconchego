import NextAuth from 'next-auth'
import Credentials from 'next-auth/providers/credentials'
import { db } from '@/server/db'
import { verifyPassword } from '@/server/password'
import type { EmployeeRole } from '@/generated/prisma/client'

// The username is matched ignoring case and surrounding spaces: the tablet
// keyboard capitalizes the first letter and leaves a space after a suggestion.
// An exact match wins if two usernames differ only by case.
export async function authorizeCredentials(username: string, password: string) {
  const typed = username.trim()
  const found = await db.employee.findMany({ where: { username: { equals: typed, mode: 'insensitive' } } })
  const e = found.find((f) => f.username === typed) ?? (found.length === 1 ? found[0] : null)
  if (!e || !e.active) return null
  if (!(await verifyPassword(password, e.passwordHash))) return null
  return { id: String(e.id), name: e.name, role: e.role as EmployeeRole }
}

const authSecret = process.env.AUTH_SECRET
if (!authSecret && process.env.NODE_ENV === 'production') {
  throw new Error('AUTH_SECRET is required in production')
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  secret: authSecret ?? 'dev-only-insecure-secret',
  session: { strategy: 'jwt' },
  pages: { signIn: '/login' },
  providers: [
    Credentials({
      credentials: { username: {}, password: {} },
      authorize: async (creds) => {
        const username = String(creds?.username ?? '')
        const password = String(creds?.password ?? '')
        if (!username || !password) return null
        return authorizeCredentials(username, password)
      },
    }),
  ],
  callbacks: {
    jwt({ token, user }) {
      if (user) {
        token.name = user.name
        token.role = (user as { role: EmployeeRole }).role
      }
      return token
    },
    session({ session, token }) {
      if (session.user) {
        session.user.id = token.sub as string
        session.user.role = token.role as EmployeeRole
      }
      return session
    },
  },
})
