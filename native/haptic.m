#import <AppKit/NSHapticFeedback.h>
#import <Foundation/NSThread.h>
#include <node_api.h>

// AppKit checks the current input device and the user's feedback preferences.
static napi_value step(napi_env env, napi_callback_info info) {
  if (NSThread.isMainThread) {
    [NSHapticFeedbackManager.defaultPerformer performFeedbackPattern:NSHapticFeedbackPatternAlignment
                                                   performanceTime:NSHapticFeedbackPerformanceTimeNow];
  }
  napi_value result;
  napi_get_undefined(env, &result);
  return result;
}

NAPI_MODULE_INIT() {
  napi_value fn;
  if (napi_create_function(env, "step", NAPI_AUTO_LENGTH, step, NULL, &fn) == napi_ok)
    napi_set_named_property(env, exports, "step", fn);
  return exports;
}
