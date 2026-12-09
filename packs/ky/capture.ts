import { sourceOf } from '@/features/packs/source/sourceOf'
import { writeArtifact } from '../../scripts/packs/writeArtifact'
import { PACK_CODE } from './code'
import { KY_PACK } from './index'
import { KY_DEFAULT_LICENSE_TYPES } from './licenseTypes'

writeArtifact('packs/ky', sourceOf(KY_PACK, PACK_CODE, KY_DEFAULT_LICENSE_TYPES))
