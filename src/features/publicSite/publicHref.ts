export function parcelPublicHref(parcelId: string): string {
  return `/parcels/${parcelId}`
}

export function applicationPublicHref(app: {
  state: string
  parcelId: string
  withheld: boolean
}): string | null {
  return app.state === 'draft' || app.withheld ? null : parcelPublicHref(app.parcelId)
}

export function casePublicHref(disclosed: boolean, parcelId: string | null): string | null {
  return disclosed && parcelId !== null ? parcelPublicHref(parcelId) : null
}
