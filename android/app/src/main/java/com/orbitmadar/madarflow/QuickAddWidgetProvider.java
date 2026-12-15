package com.orbitmadar.madarflow;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;

/**
 * The home-screen widget: three buttons, no numbers. Nothing about the person's money is
 * drawn here, so it is safe to leave on a screen others can see. A tap opens the app
 * (behind the app lock, if it is on) straight into the add form.
 */
public class QuickAddWidgetProvider extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] appWidgetIds) {
        for (int id : appWidgetIds) manager.updateAppWidget(id, build(context));
    }

    static RemoteViews build(Context context) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.quick_add_widget);
        views.setOnClickPendingIntent(R.id.widget_expense, launch(context, "expense", 1));
        views.setOnClickPendingIntent(R.id.widget_income, launch(context, "income", 2));
        views.setOnClickPendingIntent(R.id.widget_scan, launch(context, "scan", 3));
        return views;
    }

    private static PendingIntent launch(Context context, String kind, int requestCode) {
        Intent intent = new Intent(context, MainActivity.class)
            .setAction(QuickAddStore.ACTION)
            .putExtra(QuickAddStore.EXTRA_KIND, kind)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }
}
