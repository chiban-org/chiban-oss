import { sourceOf } from '@/features/packs/source/sourceOf'
import { writeArtifact } from '../../scripts/packs/writeArtifact'
import { PACK_CODE } from './code'
import { ME_PACK } from './index'
import { ME_DEFAULT_LICENSE_TYPES } from './licenseTypes'

writeArtifact('packs/me', sourceOf(ME_PACK, PACK_CODE, ME_DEFAULT_LICENSE_TYPES))
