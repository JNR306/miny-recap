
import type {
  PageDataSchema,
} from '../../../schemas/src/pages'

import type {
  PlayerPageContext,
  PlayerPageDataSource,
} from './data-source'

export type PageFieldResolver<TValue> = (
  context: PlayerPageContext,
  source: PlayerPageDataSource,
) => TValue | Promise<TValue>

export interface PageDefinition<TData extends object> {
  schema: PageDataSchema<TData>
  resolvers: {
    [K in keyof TData]: PageFieldResolver<TData[K]>
  }
}

export interface ResolvedPageData<TData extends object> {
  pageType: string
  schemaVersion: number
  data: TData
}

export function definePage<TData extends object>(
  definition: PageDefinition<TData>,
): PageDefinition<TData> {
  return definition
}

export async function resolvePageData<TData extends object>(
  definition: PageDefinition<TData>,
  context: PlayerPageContext,
  source: PlayerPageDataSource,
): Promise<ResolvedPageData<TData>> {
  const schemaFields = Object.keys(definition.schema.fields)
  const resolverFields = Object.keys(definition.resolvers)

  if (
    schemaFields.length !== resolverFields.length ||
    schemaFields.some((field) => !resolverFields.includes(field))
  ) {
    throw new Error(
      `Page "${definition.schema.type}" has mismatching schema fields and resolvers.`,
    )
  }

  const resolvedFields = await Promise.all(
    schemaFields.map(async (field) => {
      const resolver = definition.resolvers[field as keyof TData] as PageFieldResolver<unknown>

      return [field, await resolver(context, source)] as const
    }),
  )

  return {
    pageType: definition.schema.type,
    schemaVersion: definition.schema.version,
    data: Object.fromEntries(resolvedFields) as TData,
  }
}
