#include <stdio.h>
#include "moonbit.h"

MOONBIT_FFI_EXPORT
void bpmn_stderr(moonbit_bytes_t bytes) {
  fwrite(bytes, 1, Moonbit_array_length(bytes), stderr);
  fputc('\n', stderr);
}
