/** @jsxImportSource react */
/**
 * The kit's thumbnail: its name and license beside a sign-in card in light and a few controls in
 * dark, drawn with the kit's own components, at the 2:1 shape a link preview and the gallery show.
 */
import type { ReactElement } from 'react'

import { kitComponent, type KitAbout, type KitMarks, type KitModules } from '../kit'

export function thumbnail(
  marks: KitMarks,
  modules: KitModules,
  about: KitAbout,
  page: string
): ReactElement {
  const component = (module: string, name: string) => kitComponent(modules, module, name)
  const Card = component('card', 'Card')
  const CardHeader = component('card', 'CardHeader')
  const CardTitle = component('card', 'CardTitle')
  const CardDescription = component('card', 'CardDescription')
  const CardContent = component('card', 'CardContent')
  const CardFooter = component('card', 'CardFooter')
  const Button = component('button', 'Button')
  const Badge = component('badge', 'Badge')
  const Input = component('input', 'Input')
  const Label = component('label', 'Label')
  const Switch = component('switch', 'Switch')
  const Checkbox = component('checkbox', 'Checkbox')
  const Slider = component('slider', 'Slider')
  const Progress = component('progress', 'Progress')
  const Tabs = component('tabs', 'Tabs')
  const TabsList = component('tabs', 'TabsList')
  const TabsTrigger = component('tabs', 'TabsTrigger')
  return (
    <section
      {...marks.thumbnail(page)}
      className="flex h-[600px] w-[1200px] items-center gap-12 overflow-hidden bg-muted p-16 text-foreground"
    >
      <div className="flex w-[340px] shrink-0 flex-col gap-5">
        <h1 className="text-6xl font-semibold tracking-tight">shadcn/ui</h1>
        <p className="text-xl text-muted-foreground">
          Every component in every variant and state, in light and dark.
        </p>
        <div className="flex gap-2">
          <Badge>Library</Badge>
          <Badge variant="outline">{about.license}</Badge>
        </div>
      </div>
      <Card className="w-[320px] shrink-0">
        <CardHeader>
          <CardTitle>Sign in</CardTitle>
          <CardDescription>Enter your email to continue.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <Label htmlFor="thumbnail-email">Email</Label>
          <Input id="thumbnail-email" placeholder="you@example.com" />
          <div className="flex items-center gap-2">
            <Checkbox id="thumbnail-remember" defaultChecked />
            <Label htmlFor="thumbnail-remember">Remember me</Label>
          </div>
        </CardContent>
        <CardFooter className="flex gap-2">
          <Button className="flex-1">Continue</Button>
          <Button variant="outline">Cancel</Button>
        </CardFooter>
      </Card>
      <div
        {...marks.mode('Dark')}
        className="flex w-[240px] shrink-0 flex-col gap-5 rounded-xl border border-border bg-background p-6 text-foreground"
      >
        <Tabs defaultValue="design">
          <TabsList>
            <TabsTrigger value="design">Design</TabsTrigger>
            <TabsTrigger value="code">Code</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="flex items-center justify-between">
          <Label htmlFor="thumbnail-sync">Sync</Label>
          <Switch id="thumbnail-sync" defaultChecked />
        </div>
        <Slider defaultValue={[60]} max={100} />
        <Progress value={40} />
        <div className="flex gap-2">
          <Button size="sm">Save</Button>
          <Button size="sm" variant="secondary">
            Share
          </Button>
        </div>
      </div>
    </section>
  )
}
