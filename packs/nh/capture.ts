import { NH_PACK } from '@packs/nh'
import { PACK_CODE } from '@packs/nh/code'
import { NH_DEFAULT_LICENSE_TYPES } from '@packs/nh/licenseTypes'
import { sourceOf } from '@/features/packs/source/sourceOf'
import { writeArtifact } from '../../scripts/packs/writeArtifact'

writeArtifact('packs/nh', sourceOf(NH_PACK, PACK_CODE, NH_DEFAULT_LICENSE_TYPES))
