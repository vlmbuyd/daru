#import <Foundation/Foundation.h>
#import <EventKit/EventKit.h>
#include <node_api.h>

// Load inside the signed app so macOS attributes access to Daru, not a CLI helper.
static BOOL configured(void) {
  NSString *key = @"NSCalendarsUsageDescription";
  if (@available(macOS 14.0, *)) key = @"NSCalendarsFullAccessUsageDescription";
  return [[NSBundle.mainBundle objectForInfoDictionaryKey:key] length] > 0;
}

static BOOL canRead(EKAuthorizationStatus status) {
  if (@available(macOS 14.0, *)) return status == EKAuthorizationStatusFullAccess;
  return status == EKAuthorizationStatusAuthorized;
}

static NSDictionary *readCalendar(NSDictionary *input) {
  NSString *op = input[@"op"];
  BOOL list = [op isEqual:@"calendars"];
  if (!configured() || (!list && ![op isEqual:@"events"])) return @{@"error": @"unavailable"};
  EKAuthorizationStatus status = [EKEventStore authorizationStatusForEntityType:EKEntityTypeEvent];
  EKEventStore *store = [[EKEventStore alloc] init];
  if (!canRead(status) && list && [input[@"request"] boolValue] &&
      status != EKAuthorizationStatusDenied && status != EKAuthorizationStatusRestricted) {
    // This wait occurs on a Node worker. EventKit may deliver its callback on any queue.
    dispatch_semaphore_t finished = dispatch_semaphore_create(0);
    EKEventStoreRequestAccessCompletionHandler callback = ^(BOOL granted, NSError *error) {
      dispatch_semaphore_signal(finished);
    };
    if (@available(macOS 14.0, *)) [store requestFullAccessToEventsWithCompletion:callback];
    else [store requestAccessToEntityType:EKEntityTypeEvent completion:callback];
    if (dispatch_semaphore_wait(finished, dispatch_time(DISPATCH_TIME_NOW, 120 * NSEC_PER_SEC)))
      return @{@"error": @"timeout"};
    status = [EKEventStore authorizationStatusForEntityType:EKEntityTypeEvent];
  }
  if (!canRead(status)) return @{@"error": @"permission"};

  NSMutableArray *choices = [NSMutableArray array];
  NSMutableArray<EKCalendar *> *selected = [NSMutableArray array];
  NSArray *ids = input[@"ids"];
  for (EKCalendar *calendar in [store calendarsForEntityType:EKEntityTypeEvent]) {
    // Google accounts sync via CalDAV. Provider names can be customized by the owner.
    if (calendar.source.sourceType != EKSourceTypeCalDAV || !calendar.calendarIdentifier.length) continue;
    if (list) [choices addObject:@{@"id": calendar.calendarIdentifier, @"source": calendar.source.title ?: @"",
                                  @"title": calendar.title ?: @""}];
    else if ([ids containsObject:calendar.calendarIdentifier]) [selected addObject:calendar];
  }
  if (list) return @{@"calendars": choices};
  // An unfiltered predicate can include every calendar. Fail closed on a lost account.
  if (!selected.count || selected.count != ids.count) return @{@"error": @"missing"};
  NSDate *start = [NSDate dateWithTimeIntervalSince1970:[input[@"from"] doubleValue] / 1000];
  NSDate *end = [NSDate dateWithTimeIntervalSince1970:[input[@"to"] doubleValue] / 1000];
  if ([end timeIntervalSinceDate:start] <= 0 || [end timeIntervalSinceDate:start] > 368 * 86400)
    return @{@"error": @"range"};
  NSPredicate *predicate = [store predicateForEventsWithStartDate:start endDate:end calendars:selected];
  NSArray<EKEvent *> *events = [store eventsMatchingPredicate:predicate];
  if (!events) return @{@"error": @"read"};
  if (events.count > 10000) return @{@"error": @"limit"};

  NSISO8601DateFormatter *iso = [[NSISO8601DateFormatter alloc] init];
  NSDateFormatter *day = [[NSDateFormatter alloc] init];
  day.locale = [NSLocale localeWithLocaleIdentifier:@"en_US_POSIX"];
  day.calendar = [NSCalendar calendarWithIdentifier:NSCalendarIdentifierGregorian];
  day.dateFormat = @"yyyy-MM-dd";
  NSMutableArray *rows = [NSMutableArray array];
  for (EKEvent *event in events) {
    if (event.status == EKEventStatusCanceled || !event.startDate || !event.endDate ||
        !event.calendarItemIdentifier.length || ![ids containsObject:event.calendar.calendarIdentifier]) continue;
    BOOL repeats = event.hasRecurrenceRules || event.isDetached;
    NSString *instance = repeats ? [iso stringFromDate:event.occurrenceDate ?: event.startDate] : @"";
    NSString *key = event.allDay ? @"date" : @"dateTime";
    if (event.allDay) day.timeZone = event.timeZone ?: NSTimeZone.localTimeZone;
    [rows addObject:@{
      @"calendar": event.calendar.calendarIdentifier, @"id": event.calendarItemIdentifier,
      @"instance": instance, @"summary": event.title ?: @"",
      @"start": @{key: event.allDay ? [day stringFromDate:event.startDate] : [iso stringFromDate:event.startDate]},
      @"end": @{key: event.allDay ? [day stringFromDate:event.endDate] : [iso stringFromDate:event.endDate]}
    }];
  }
  return @{@"events": rows};
}

typedef struct {
  napi_async_work work;
  napi_deferred deferred;
  char *input;
  char *output;
} CalendarRequest;

static void execute(napi_env env, void *data) {
  CalendarRequest *request = data;
  @autoreleasepool {
    @try {
      NSData *input = [NSData dataWithBytes:request->input length:strlen(request->input)];
      NSDictionary *args = [NSJSONSerialization JSONObjectWithData:input options:0 error:nil];
      NSData *result = [NSJSONSerialization dataWithJSONObject:readCalendar(args) options:0 error:nil];
      if (result) request->output = strdup([[NSString alloc] initWithData:result encoding:NSUTF8StringEncoding].UTF8String);
    } @catch (NSException *exception) { /* Never expose private calendar details in errors. */ }
  }
}

static void complete(napi_env env, napi_status status, void *data) {
  CalendarRequest *request = data;
  napi_value result;
  napi_create_string_utf8(env, request->output ?: "{\"error\":\"read\"}", NAPI_AUTO_LENGTH, &result);
  napi_resolve_deferred(env, request->deferred, result);
  napi_delete_async_work(env, request->work);
  free(request->input);
  free(request->output);
  free(request);
}

static napi_value run(napi_env env, napi_callback_info info) {
  size_t argc = 1, length;
  napi_value args[1], label, promise;
  napi_get_cb_info(env, info, &argc, args, NULL, NULL);
  if (!argc || napi_get_value_string_utf8(env, args[0], NULL, 0, &length) != napi_ok || length > 131072) {
    napi_throw_type_error(env, NULL, "Invalid calendar request");
    return NULL;
  }
  CalendarRequest *request = calloc(1, sizeof(CalendarRequest));
  request->input = malloc(length + 1);
  napi_get_value_string_utf8(env, args[0], request->input, length + 1, &length);
  napi_create_string_utf8(env, "DaruCalendar", NAPI_AUTO_LENGTH, &label);
  napi_create_promise(env, &request->deferred, &promise);
  if (napi_create_async_work(env, NULL, label, execute, complete, request, &request->work) != napi_ok ||
      napi_queue_async_work(env, request->work) != napi_ok) {
    if (request->work) napi_delete_async_work(env, request->work);
    free(request->input);
    free(request);
    napi_throw_error(env, NULL, "Calendar unavailable");
    return NULL;
  }
  return promise;
}

NAPI_MODULE_INIT() {
  napi_value fn, available;
  napi_get_boolean(env, configured(), &available);
  napi_set_named_property(env, exports, "available", available);
  napi_create_function(env, "run", NAPI_AUTO_LENGTH, run, NULL, &fn);
  napi_set_named_property(env, exports, "run", fn);
  return exports;
}
