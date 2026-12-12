<?php
/**
 * Страница-инструмент проекта: вкладка в ряду «Задачи», «Канбан», «Информация», на всю ширину, правая колонка проекта (parts/project-side) та же, что у задач, канбана и информации.
 * Своё содержимое страница выводит шаблоном templates/tools/{key}.php, строку фильтров дополняет tools/{key}-filters.php
 * (если есть). Скрипт страницы — src/js/tools/{key}.js, начальные значения — JSON в #tool-data (не выполняется: CSP).
 *
 * @package Office\App
 *
 * @var array<string,mixed> $args Экран.
 */

defined( 'ABSPATH' ) || exit;

$office_project = $args['data']['project'];
$office_key     = (string) $args['data']['tool'];
$office_type    = (string) ( $args['data']['tool_type'] ?? Office\Core\Tools::type_of( $office_key ) ?? $office_key );
$office_pid     = (int) $office_project['id'];
$office_filters = OFFICE_APP_DIR . '/templates/tools/' . $office_type . '-filters.php';
?>
<main class="main" id="main" data-tool-page="<?php echo esc_attr( $office_key ); ?>" data-tool-type="<?php echo esc_attr( $office_type ); ?>" data-project="<?php echo (int) $office_pid; ?>" data-import-max="<?php echo (int) ( Office\Core\Tools::page( $office_key )?->import_max() ?? Office\Core\Tools::IMPORT_MAX ); ?>">

		<?php
		office_view(
			'parts/project-head',
			array(
				'project' => $office_project,
				'tab'     => 'tool:' . $office_key,
				'tasks'   => 0,
				'dirs'    => 0,
				'filters' => static function () use ( $office_type, $office_filters, $args ): void {
					if ( is_readable( $office_filters ) ) {
						office_view( 'tools/' . $office_type . '-filters', $args['data'] );
					}
					?>
					<div class="filters__end">
						<?php if ( 'wall' === $office_type ) : ?>
						<button class="sbtn iobtn" type="button" data-wl-settings><?php echo office_icon( 'settings', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Поля и фильтры</button>
						<?php elseif ( 'goal-path' === $office_type ) : ?>
						<button class="sbtn iobtn" type="button" aria-haspopup="dialog" data-gp-settings><?php echo office_icon( 'settings', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Настройки</button>
						<?php elseif ( 'workouts' === $office_type ) : ?>
						<button class="sbtn iobtn" type="button" aria-haspopup="dialog" data-wk-settings><?php echo office_icon( 'settings', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Настройки</button>
						<?php elseif ( 'promo' === $office_type ) : ?>
						<button class="sbtn iobtn" type="button" aria-haspopup="dialog" data-pm-settings><?php echo office_icon( 'settings', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Настройки</button>
						<?php elseif ( 'concepts' === $office_type ) : ?>
						<button class="sbtn iobtn" type="button" aria-haspopup="dialog" data-cp-settings><?php echo office_icon( 'settings', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Настройки</button>
						<?php elseif ( 'google' === $office_type ) : ?>
						<div class="seg gpage__seg" role="group" aria-label="Режим документа" data-gpage-mode-group>
							<button class="seg__b" type="button" data-gpage-mode="preview" aria-pressed="true">Просмотр</button>
							<button class="seg__b" type="button" data-gpage-mode="edit" aria-pressed="false">Правка</button>
						</div>
						<button class="sbtn iobtn" type="button" data-gpage-set-url><?php echo office_icon( 'link', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Ссылка</button>
						<a class="sbtn iobtn" href="#" target="_blank" rel="noopener noreferrer" data-gpage-open hidden><?php echo office_icon( 'arrow-up-right', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Открыть в Google</a>
						<button class="sbtn iobtn" type="button" data-gpage-full aria-pressed="false" hidden><?php echo office_icon( 'maximize', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>На весь экран</button>
						<button class="sbtn iobtn" type="button" aria-haspopup="dialog" data-gpage-settings><?php echo office_icon( 'settings', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Настройки</button>
						<?php elseif ( 'html' === $office_type ) : ?>
						<button class="sbtn iobtn" type="button" data-hpage-reload><?php echo office_icon( 'repeat', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Обновить</button>
						<button class="sbtn iobtn" type="button" aria-haspopup="dialog" data-hpage-edit-code><?php echo office_icon( 'code', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Код</button>
						<button class="sbtn iobtn" type="button" data-hpage-full aria-pressed="false" hidden><?php echo office_icon( 'maximize', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>На весь экран</button>
						<button class="sbtn iobtn" type="button" aria-haspopup="dialog" data-hpage-settings><?php echo office_icon( 'settings', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Настройки</button>
						<?php endif; ?>
						<?php if ( ! in_array( $office_type, array( 'google', 'html' ), true ) ) : ?>
							<?php office_io_button( 'tool' ); ?>
						<?php endif; ?>
					</div>
					<?php
				},
			)
		);
		?>

		<?php
		$office_boot_values = $args['data']['values'];
		if ( 'html' === $office_type && isset( $office_boot_values['values']['page.html'] ) ) {
			$office_boot_values['values']['_html_len'] = (string) strlen( (string) $office_boot_values['values']['page.html'] );
			unset( $office_boot_values['values']['page.html'] );
		}
		?>
		<script type="application/json" id="tool-data"><?php echo wp_json_encode( $office_boot_values, JSON_HEX_TAG | JSON_HEX_AMP | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></script>

		<section class="tpage" aria-label="<?php echo esc_attr( (string) $args['data']['title'] ); ?>">
			<?php office_view( 'tools/' . $office_type, $args['data'] ); ?>
		</section>
</main>

<?php
office_view(
	'parts/project-side',
	array(
		'project_id' => $office_pid,
		'screen'     => 'board',
		'blocks'     => $office_project['blocks'] ?? array(),
	)
);
?>
