/** @jsxImportSource react */
/**
 * shadcn/ui's blocks as whole screens, each laid out as its registry page lays out the
 * components the block installs, in a frame of a screen's size that holds what the page fixes
 * to the viewport, such as an app's sidebar.
 */
import type { ComponentType, ReactElement } from 'react'

import { kitComponent, type KitComponentProps, type KitModules } from '../kit'

/** A block's name on the page and how its registry page composes its components. */
interface Block {
  name: string
  draw: (
    component: (module: string, name: string) => ComponentType<KitComponentProps>,
    modules: KitModules
  ) => ReactElement
}

/** The size of the screen a block is drawn in. */
const SCREEN = 'relative h-[900px] w-[1280px] overflow-hidden [transform:translateZ(0)]'

const BLOCKS: Record<string, Block> = {
  'login-03': {
    name: 'Login',
    draw: (component) => {
      const LoginForm = component('login-form', 'LoginForm')
      return (
        <div className="flex min-h-full flex-col items-center justify-center gap-6 bg-muted p-10">
          <div className="flex w-full max-w-sm flex-col gap-6">
            <a href="#" className="flex items-center gap-2 self-center font-medium">
              <div className="flex size-6 items-center justify-center rounded-md bg-primary text-primary-foreground" />
              Acme Inc.
            </a>
            <LoginForm />
          </div>
        </div>
      )
    }
  },
  'signup-01': {
    name: 'Signup',
    draw: (component) => {
      const SignupForm = component('signup-form', 'SignupForm')
      return (
        <div className="flex min-h-full w-full items-center justify-center p-10">
          <div className="w-full max-w-sm">
            <SignupForm />
          </div>
        </div>
      )
    }
  },
  'sidebar-07': {
    name: 'Sidebar',
    draw: (component) => {
      const SidebarProvider = component('sidebar', 'SidebarProvider')
      const SidebarInset = component('sidebar', 'SidebarInset')
      const SidebarTrigger = component('sidebar', 'SidebarTrigger')
      const AppSidebar = component('app-sidebar', 'AppSidebar')
      const Separator = component('separator', 'Separator')
      const Breadcrumb = component('breadcrumb', 'Breadcrumb')
      const BreadcrumbList = component('breadcrumb', 'BreadcrumbList')
      const BreadcrumbItem = component('breadcrumb', 'BreadcrumbItem')
      const BreadcrumbLink = component('breadcrumb', 'BreadcrumbLink')
      const BreadcrumbPage = component('breadcrumb', 'BreadcrumbPage')
      const BreadcrumbSeparator = component('breadcrumb', 'BreadcrumbSeparator')
      return (
        <SidebarProvider>
          <AppSidebar />
          <SidebarInset>
            <header className="flex h-16 shrink-0 items-center gap-2">
              <div className="flex items-center gap-2 px-4">
                <SidebarTrigger className="-ml-1" />
                <Separator
                  orientation="vertical"
                  className="mr-2 data-vertical:h-4 data-vertical:self-auto"
                />
                <Breadcrumb>
                  <BreadcrumbList>
                    <BreadcrumbItem className="hidden md:block">
                      <BreadcrumbLink href="#">Build Your Application</BreadcrumbLink>
                    </BreadcrumbItem>
                    <BreadcrumbSeparator className="hidden md:block" />
                    <BreadcrumbItem>
                      <BreadcrumbPage>Data Fetching</BreadcrumbPage>
                    </BreadcrumbItem>
                  </BreadcrumbList>
                </Breadcrumb>
              </div>
            </header>
            <div className="flex flex-1 flex-col gap-4 p-4 pt-0">
              <div className="grid auto-rows-min gap-4 md:grid-cols-3">
                <div className="aspect-video rounded-xl bg-muted/50" />
                <div className="aspect-video rounded-xl bg-muted/50" />
                <div className="aspect-video rounded-xl bg-muted/50" />
              </div>
              <div className="min-h-screen flex-1 rounded-xl bg-muted/50 md:min-h-min" />
            </div>
          </SidebarInset>
        </SidebarProvider>
      )
    }
  }
}

/** Each block's screen, named after it, as the kit's page shows them. */
export function blockScreens(modules: KitModules): ReactElement[] {
  const component = (module: string, name: string) => kitComponent(modules, module, name)
  return Object.entries(BLOCKS).map(([id, { name, draw }]) => (
    <div key={id} className="flex flex-col gap-4">
      <h2 className="text-sm font-medium text-muted-foreground">{name}</h2>
      {/* The border frames the screen, outside what the block fills. */}
      <div className="w-fit overflow-hidden rounded-xl border">
        <div className={`${SCREEN} bg-background`}>{draw(component)}</div>
      </div>
    </div>
  ))
}
