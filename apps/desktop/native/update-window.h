#import <Cocoa/Cocoa.h>

@class NomiUpdateDriver;

@interface NomiUpdateWindow : NSObject <NSWindowDelegate>
- (instancetype)initWithDriver:(NomiUpdateDriver *)driver chinese:(BOOL)chinese;
- (void)show;
- (void)refresh;
- (void)close;
@end
